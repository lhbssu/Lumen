using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace LumenVPN.OpenVpn
{
    public class EngineStateEventArgs : EventArgs
    {
        public string State;
        public string Name;
        public string LocalIp;
        public string RemoteIp;
        public string Message;
    }

    public class EngineByteCountEventArgs : EventArgs
    {
        public long Received;
        public long Sent;
    }

    public class EngineNeedAuthEventArgs : EventArgs
    {
        public string ProfilePath;
        public string Kind;
        public string Message;
    }

    public class EngineErrorEventArgs : EventArgs
    {
        public string Message;
    }

    public class EngineClient : IDisposable
    {
        public const string PipeName = "LumenVPN.Engine";

        private readonly object _writeGate = new object();
        private NamedPipeClientStream _pipe;
        private StreamReader _reader;
        private StreamWriter _writer;
        private string _token;
        private Process _engineProcess;
        private bool _authenticated;
        private bool _disposed;
        private Task _readTask;

        public bool IsEngineReady { get { return _authenticated; } }

        public event EventHandler EngineReady;
        public event EventHandler<EngineStateEventArgs> StateChanged;
        public event EventHandler<EngineByteCountEventArgs> ByteCount;
        public event EventHandler<EngineNeedAuthEventArgs> NeedAuth;
        public event EventHandler<EngineErrorEventArgs> Error;
        public event EventHandler Disconnected;

        public async Task EnsureStartedAsync()
        {
            if (_authenticated) return;

            _token = Guid.NewGuid().ToString("N");
            StartEngineProcess(_token);

            DateTime deadline = DateTime.UtcNow.AddSeconds(55);
            Exception last = null;
            while (DateTime.UtcNow < deadline)
            {
                try
                {
                    _pipe = new NamedPipeClientStream(".", PipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
                    _pipe.Connect(320);
                    last = null;
                    break;
                }
                catch (TimeoutException ex)
                {
                    last = ex;
                    DisposePipe();
                    await Task.Delay(240).ConfigureAwait(false);
                }
                catch (IOException ex)
                {
                    last = ex;
                    DisposePipe();
                    await Task.Delay(240).ConfigureAwait(false);
                }
            }

            if (_pipe == null || !_pipe.IsConnected)
            {
                DisposePipe();
                throw new EngineException("本地加密引擎未能启动。" +
                    (last != null ? "\n" + last.Message : ""));
            }

            _reader = new StreamReader(_pipe, new UTF8Encoding(false), false, 4096, true);
            _writer = new StreamWriter(_pipe, new UTF8Encoding(false), 4096, true);
            _writer.AutoFlush = true;

            WriteLine("AUTH|" + _token);
            string response = await ReadLineWithTimeoutAsync(7000).ConfigureAwait(false);
            if (response == null || response.Trim() != "AUTH_OK")
            {
                DisposePipe();
                throw new EngineException("本地加密引擎握手失败。");
            }

            _authenticated = true;
            if (EngineReady != null) EngineReady(this, EventArgs.Empty);
            _readTask = Task.Run(new Action(ReadLoop));
        }

        public async Task ConnectAsync(Profile profile, string username, string password)
        {
            if (profile == null) throw new ArgumentNullException("profile");
            await EnsureStartedAsync().ConfigureAwait(false);
            string line = "CONNECT|" + B64(profile.FilePath) + "|" + B64(username) + "|" + B64(password);
            WriteLine(line);
        }

        public void ProvideCredentials(string username, string password)
        {
            WriteLine("CREDENTIALS|" + B64(username) + "|" + B64(password));
        }

        public void Disconnect()
        {
            try { WriteLine("DISCONNECT"); }
            catch { }
        }

        public void Ping()
        {
            try { WriteLine("PING"); }
            catch { }
        }

        public void Shutdown()
        {
            try
            {
                if (_authenticated) WriteLine("SHUTDOWN");
            }
            catch { }
            DisposePipe();
        }

        private void StartEngineProcess(string token)
        {
            string exe = AppPaths.ExecutablePath;
            if (!File.Exists(exe))
                throw new EngineException("找不到 Lumen 引擎程序。");

            ProcessStartInfo info = new ProcessStartInfo();
            info.FileName = exe;
            info.Arguments = "--engine --token " + token;
            info.UseShellExecute = true;
            info.WindowStyle = ProcessWindowStyle.Hidden;
            info.Verb = "runas";

            try
            {
                _engineProcess = Process.Start(info);
            }
            catch (Win32Exception ex)
            {
                if (ex.NativeErrorCode == 1223)
                    throw new EngineException("已取消管理员授权。\n建立 VPN 隧道需要管理员权限。");
                throw new EngineException("无法启动本地加密引擎。\n" + ex.Message);
            }
        }

        private void ReadLoop()
        {
            try
            {
                while (!_disposed)
                {
                    string line = _reader.ReadLine();
                    if (line == null) break;
                    HandleLine(line);
                }
            }
            catch (Exception ex)
            {
                if (!_disposed) AppLog.Write("Engine pipe read failed: " + ex.Message);
            }
            finally
            {
                if (!_disposed)
                {
                    _authenticated = false;
                    if (Disconnected != null)
                    {
                        try { Disconnected(this, EventArgs.Empty); }
                        catch { }
                    }
                }
            }
        }

        private void HandleLine(string line)
        {
            string[] parts = line.Split('|');
            if (parts.Length == 0) return;
            string command = parts[0];

            if (command == "STATE" && parts.Length >= 6)
            {
                EngineStateEventArgs args = new EngineStateEventArgs();
                args.State = parts[1];
                args.Name = FromB64(parts[2]);
                args.LocalIp = FromB64(parts[3]);
                args.RemoteIp = FromB64(parts[4]);
                args.Message = FromB64(parts[5]);
                if (StateChanged != null) StateChanged(this, args);
            }
            else if (command == "BYTES" && parts.Length >= 3)
            {
                long rx;
                long tx;
                if (long.TryParse(parts[1], out rx) && long.TryParse(parts[2], out tx))
                {
                    EngineByteCountEventArgs args = new EngineByteCountEventArgs();
                    args.Received = rx;
                    args.Sent = tx;
                    if (ByteCount != null) ByteCount(this, args);
                }
            }
            else if (command == "NEEDAUTH" && parts.Length >= 4)
            {
                EngineNeedAuthEventArgs args = new EngineNeedAuthEventArgs();
                args.ProfilePath = FromB64(parts[1]);
                args.Kind = FromB64(parts[2]);
                args.Message = FromB64(parts[3]);
                if (NeedAuth != null) NeedAuth(this, args);
            }
            else if (command == "ERROR" && parts.Length >= 2)
            {
                EngineErrorEventArgs args = new EngineErrorEventArgs();
                args.Message = FromB64(parts[1]);
                if (Error != null) Error(this, args);
            }
            else if (command == "LOG" && parts.Length >= 2)
            {
                string log = FromB64(parts[1]);
                if (!string.IsNullOrEmpty(log)) AppLog.Write("ovpn: " + log);
            }
        }

        private void WriteLine(string line)
        {
            lock (_writeGate)
            {
                if (_writer == null) throw new InvalidOperationException("Engine is not connected.");
                _writer.WriteLine(line);
                _writer.Flush();
            }
        }

        private async Task<string> ReadLineWithTimeoutAsync(int milliseconds)
        {
            Task<string> read = _reader.ReadLineAsync();
            Task delay = Task.Delay(milliseconds);
            Task completed = await Task.WhenAny(read, delay).ConfigureAwait(false);
            if (completed != read) return null;
            return await read.ConfigureAwait(false);
        }

        private static string B64(string value)
        {
            if (value == null) value = "";
            return Convert.ToBase64String(Encoding.UTF8.GetBytes(value));
        }

        private static string FromB64(string value)
        {
            try
            {
                if (string.IsNullOrEmpty(value)) return "";
                return Encoding.UTF8.GetString(Convert.FromBase64String(value));
            }
            catch
            {
                return "";
            }
        }

        private void DisposePipe()
        {
            try { if (_reader != null) _reader.Dispose(); } catch { }
            try { if (_writer != null) _writer.Dispose(); } catch { }
            try { if (_pipe != null) _pipe.Dispose(); } catch { }
            _reader = null;
            _writer = null;
            _pipe = null;
            _authenticated = false;
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            try
            {
                if (_authenticated) WriteLine("SHUTDOWN");
            }
            catch { }
            DisposePipe();
            if (_engineProcess != null)
            {
                try { _engineProcess.Dispose(); } catch { }
                _engineProcess = null;
            }
        }
    }

    public class EngineException : Exception
    {
        public EngineException(string message) : base(message) { }
    }
}

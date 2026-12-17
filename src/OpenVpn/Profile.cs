using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;

namespace LumenVPN.OpenVpn
{
    public class Profile
    {
        public string FilePath { get; set; }
        public string Name { get; set; }
        public string RemoteHost { get; set; }
        public string RemotePort { get; set; }
        public string Protocol { get; set; }
        public string Device { get; set; }
        public bool RequiresAuth { get; set; }
        public bool IsManaged { get; set; }
        public bool HasInlineCertificates { get; set; }

        public string Summary
        {
            get
            {
                string endpoint = string.IsNullOrEmpty(RemoteHost) ? UiLanguage.Text("NoServer") : RemoteHost;
                string proto = string.IsNullOrEmpty(Protocol) ? "UDP" : Protocol.ToUpperInvariant();
                string port = string.IsNullOrEmpty(RemotePort) ? "" : " " + RemotePort;
                return endpoint + "  ·  " + proto + port;
            }
        }

        public string Endpoint
        {
            get
            {
                if (string.IsNullOrEmpty(RemoteHost)) return "—";
                if (string.IsNullOrEmpty(RemotePort)) return RemoteHost;
                return RemoteHost + ":" + RemotePort;
            }
        }

        public string ProtocolLabel
        {
            get
            {
                string proto = string.IsNullOrEmpty(Protocol) ? "UDP" : Protocol.ToUpperInvariant();
                if (string.IsNullOrEmpty(Device)) return proto;
                return proto + "  ·  " + Device;
            }
        }

        public static Profile Load(string path, bool managed)
        {
            Profile profile = new Profile();
            profile.FilePath = path;
            profile.Name = Path.GetFileNameWithoutExtension(path);
            profile.RemoteHost = "";
            profile.RemotePort = "";
            profile.Protocol = "udp";
            profile.Device = "tun";
            profile.IsManaged = managed;

            try
            {
                bool inline = false;
                int remotePort = 0;
                string[] lines = File.ReadAllLines(path, Encoding.UTF8);
                for (int i = 0; i < lines.Length; i++)
                {
                    string line = lines[i].Trim();
                    if (i == 0 && line.Length > 0 && line[0] == '\uFEFF')
                        line = line.Substring(1).Trim();

                    if (line.StartsWith("<"))
                    {
                        if (line.StartsWith("</")) inline = false;
                        else inline = true;
                        if (line.IndexOf("<ca", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            line.IndexOf("<cert", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            line.IndexOf("<key", StringComparison.OrdinalIgnoreCase) >= 0 ||
                            line.IndexOf("<tls-", StringComparison.OrdinalIgnoreCase) >= 0)
                            profile.HasInlineCertificates = true;
                        continue;
                    }
                    if (inline) continue;
                    if (line.Length == 0 || line[0] == '#' || line[0] == ';') continue;

                    List<string> tokens = SplitArguments(line);
                    if (tokens.Count == 0) continue;
                    string directive = tokens[0].ToLowerInvariant();

                    if (directive == "remote" && tokens.Count >= 2)
                    {
                        if (string.IsNullOrEmpty(profile.RemoteHost))
                        {
                            profile.RemoteHost = tokens[1];
                            if (tokens.Count >= 3)
                            {
                                int parsed;
                                if (int.TryParse(tokens[2], NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed))
                                    remotePort = parsed;
                            }
                            if (tokens.Count >= 4 && string.IsNullOrEmpty(profile.Protocol))
                                profile.Protocol = NormalizeProtocol(tokens[3]);
                        }
                    }
                    else if (directive == "port" && tokens.Count >= 2)
                    {
                        int parsed;
                        if (int.TryParse(tokens[1], NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed))
                            remotePort = parsed;
                    }
                    else if (directive == "proto" && tokens.Count >= 2)
                    {
                        profile.Protocol = NormalizeProtocol(tokens[1]);
                    }
                    else if (directive == "dev" && tokens.Count >= 2)
                    {
                        profile.Device = tokens[1];
                    }
                    else if (directive == "auth-user-pass")
                    {
                        if (tokens.Count == 1) profile.RequiresAuth = true;
                    }
                    else if (directive == "askpass")
                    {
                        profile.RequiresAuth = true;
                    }
                }

                if (remotePort == 0) remotePort = 1194;
                profile.RemotePort = remotePort.ToString(CultureInfo.InvariantCulture);
            }
            catch (Exception ex)
            {
                AppLog.Write("Profile parse failed (" + path + "): " + ex.Message);
            }

            return profile;
        }

        private static string NormalizeProtocol(string value)
        {
            if (string.IsNullOrEmpty(value)) return "udp";
            string lower = value.ToLowerInvariant();
            if (lower.StartsWith("tcp")) return "tcp";
            return "udp";
        }

        internal static List<string> SplitArguments(string line)
        {
            List<string> result = new List<string>();
            StringBuilder current = new StringBuilder();
            bool quoted = false;
            char quote = '\0';
            for (int i = 0; i < line.Length; i++)
            {
                char c = line[i];
                if (quoted)
                {
                    if (c == quote)
                    {
                        quoted = false;
                    }
                    else if (c == '\\' && i + 1 < line.Length && line[i + 1] == quote)
                    {
                        current.Append(quote);
                        i++;
                    }
                    else
                    {
                        current.Append(c);
                    }
                }
                else if (c == '"' || c == '\'')
                {
                    quoted = true;
                    quote = c;
                }
                else if (char.IsWhiteSpace(c))
                {
                    if (current.Length > 0)
                    {
                        result.Add(current.ToString());
                        current.Length = 0;
                    }
                }
                else
                {
                    current.Append(c);
                }
            }
            if (current.Length > 0)
                result.Add(current.ToString());
            return result;
        }
    }
}

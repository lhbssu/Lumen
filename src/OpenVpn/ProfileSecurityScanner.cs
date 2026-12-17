using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;

namespace LumenVPN.OpenVpn
{
    internal sealed class ProfileSecurityResult
    {
        public bool Dangerous { get; set; }
        public List<string> Directives { get; private set; }

        public ProfileSecurityResult()
        {
            Directives = new List<string>();
        }
    }

    internal static class ProfileSecurityScanner
    {
        private static readonly HashSet<string> ExecutableDirectives = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "up", "down", "route-up", "route-pre-down", "ipchange", "tls-verify",
            "auth-user-pass-verify", "client-connect", "client-disconnect", "learn-address",
            "tls-crypt-v2-verify"
        };

        private static readonly HashSet<string> ExternalDirectives = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "plugin", "management", "management-client-user", "management-client-group",
            "pkcs11-providers", "cryptoapicert", "include", "config", "providers"
        };

        public static ProfileSecurityResult Scan(string path)
        {
            var result = new ProfileSecurityResult();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            string inlineBlock = "";
            string[] lines = File.ReadAllLines(path);
            for (int index = 0; index < lines.Length; index++)
            {
                string line = lines[index].Trim();
                Match open = Regex.Match(line, "^<([a-zA-Z0-9_-]+)>\\s*$");
                if (open.Success)
                {
                    inlineBlock = open.Groups[1].Value;
                    continue;
                }
                if (Regex.IsMatch(line, "^</[a-zA-Z0-9_-]+>\\s*$"))
                {
                    inlineBlock = "";
                    continue;
                }
                if ((inlineBlock.Length > 0 && !inlineBlock.Equals("connection", StringComparison.OrdinalIgnoreCase)) ||
                    line.Length == 0 || line.StartsWith("#", StringComparison.Ordinal) || line.StartsWith(";", StringComparison.Ordinal))
                    continue;

                Match directiveMatch = Regex.Match(line, "^([a-zA-Z0-9_-]+)(?:\\s+(.*))?$");
                if (!directiveMatch.Success) continue;
                string directive = directiveMatch.Groups[1].Value;
                string arguments = directiveMatch.Groups[2].Value;
                bool scriptSecurity = directive.Equals("script-security", StringComparison.OrdinalIgnoreCase) &&
                    Regex.IsMatch(arguments, "^(?:2|3)(?:\\s|$)");
                bool management = directive.StartsWith("management-", StringComparison.OrdinalIgnoreCase);
                if (!ExecutableDirectives.Contains(directive) && !ExternalDirectives.Contains(directive) && !scriptSecurity && !management)
                    continue;
                result.Dangerous = true;
                if (seen.Add(directive)) result.Directives.Add(directive);
            }
            return result;
        }
    }
}

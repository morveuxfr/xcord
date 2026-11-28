using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

internal static class Program
{
    private const string Repo = "morveuxfr/xcord";
    private const string RawBase = "https://raw.githubusercontent.com/" + Repo + "/main/release/";
    private const string ResourcePrefix = "res_";

    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    private static string Target;
    private static string InstalledExe;
    private static string LogPath;

    private sealed class Manifest
    {
        public string version { get; set; }
        public List<RemoteFile> files { get; set; }
    }

    private sealed class RemoteFile
    {
        public string name { get; set; }
        public string dest { get; set; }
        public string sha256 { get; set; }
    }

    private static int Main(string[] args)
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        Target = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "xCord");
        InstalledExe = Path.Combine(Target, "xCordInstaller.exe");
        LogPath = Path.Combine(Target, "installer.log");
        Directory.CreateDirectory(Target);

        try
        {
            string mode = Has(args, "--uninstall") ? "uninstall" : Has(args, "--watch") ? "watch" : Has(args, "--update") ? "update" : "install";
            bool noRestart = Has(args, "--no-restart") || Has(args, "--silent");
            string branch = Has(args, "--stable") ? "stable" : Has(args, "--ptb") ? "ptb" : Has(args, "--canary") ? "canary" : "auto";

            switch (mode)
            {
                case "uninstall":
                    Uninstall();
                    break;
                case "watch":
                    Watch();
                    break;
                case "update":
                    ApplyRemoteUpdate();
                    Patch(true, branch);
                    EnsureTasks();
                    break;
                default:
                    Install(branch, noRestart);
                    break;
            }

            return 0;
        }
        catch (Exception ex)
        {
            Log("FATAL " + ex);
            return 1;
        }
    }

    private static bool Has(string[] args, string flag)
    {
        return args.Any(a => string.Equals(a, flag, StringComparison.OrdinalIgnoreCase));
    }

    private static void Install(string branch, bool noRestart)
    {
        Directory.CreateDirectory(Path.Combine(Target, "dist"));
        Directory.CreateDirectory(Path.Combine(Target, "settings"));
        ExtractResources();
        CopySelf();
        RemoveLegacyScripts();
        MigrateDataFolders();
        ApplyRemoteUpdate();
        Patch(true, branch);
        EnsureTasks();

        if (!noRestart && Process.GetProcessesByName("Discord").Length == 0)
            LaunchDiscord();
    }

    private static void Uninstall()
    {
        KillDiscord();
        Patch(false, "auto");
        RunHidden("schtasks", "/Delete /TN " + Quote("xCord Auto Update") + " /F");
        RunHidden("schtasks", "/Delete /TN " + Quote("xCord Update Watcher") + " /F");
        Log("Uninstalled; settings kept in " + Target);
    }

    private static void Watch()
    {
        HashSet<int> known = DiscordIds();
        while (true)
        {
            Thread.Sleep(2000);
            HashSet<int> current = DiscordIds();
            bool started = current.Any(id => !known.Contains(id));

            if (started)
            {
                Thread.Sleep(3000);
                current = DiscordIds();

                if (current.Count > 0)
                {
                    Manifest manifest;
                    if (TryGetManifest(out manifest) && IsUpdateNeeded(manifest, ReadVersion()))
                    {
                        Log("Update detected on Discord start: " + manifest.version);
                        if (KillDiscord())
                        {
                            ApplyRemoteUpdate();
                            Patch(true, "auto");
                            LaunchDiscord();
                            Thread.Sleep(10000);
                        }
                        else
                        {
                            Log("Update reporté : Discord ne s'est pas arrêté");
                        }
                    }
                }
            }

            known = DiscordIds();
        }
    }

    private static void ExtractResources()
    {
        Assembly asm = Assembly.GetExecutingAssembly();
        foreach (string name in asm.GetManifestResourceNames())
        {
            if (!name.StartsWith(ResourcePrefix, StringComparison.Ordinal)) continue;

            string file = name.Substring(ResourcePrefix.Length);
            string dest = file == "VencordInstallerCli.exe"
                ? Path.Combine(Target, file)
                : Path.Combine(Target, "dist", file);

            Directory.CreateDirectory(Path.GetDirectoryName(dest));
            using (Stream input = asm.GetManifestResourceStream(name))
            using (FileStream output = File.Create(dest))
                input.CopyTo(output);
        }
    }

    private static void CopySelf()
    {
        string source = Assembly.GetExecutingAssembly().Location;
        if (string.Equals(Path.GetFullPath(source), Path.GetFullPath(InstalledExe), StringComparison.OrdinalIgnoreCase)) return;
        File.Copy(source, InstalledExe, true);
    }

    private static void RemoveLegacyScripts()
    {
        string[] legacy =
        {
            "install.cmd", "update.cmd", "uninstall.cmd", "init.cmd", "watch.cmd",
            "xCordUpdate.ps1", "xCordWatch.ps1"
        };

        foreach (string name in legacy)
        {
            string path = Path.Combine(Target, name);
            if (File.Exists(path))
            {
                try { File.Delete(path); }
                catch (Exception ex) { Log("Could not remove " + name + ": " + ex.Message); }
            }
        }
    }

    private static void MigrateDataFolders()
    {
        string app = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        MoveFolder(Path.Combine(app, "Vencord"), Path.Combine(app, "xCord"));
        MoveFolder(Path.Combine(app, "VencordData"), Path.Combine(app, "xCordData"));
        MoveFolder(Path.Combine(local, "Vencord"), Path.Combine(local, "xCord"));
        MoveFolder(Path.Combine(local, "VencordData"), Path.Combine(local, "xCordData"));
    }

    private static void MoveFolder(string source, string dest)
    {
        if (Directory.Exists(source) && !Directory.Exists(dest))
        {
            try { Directory.Move(source, dest); }
            catch (Exception ex) { Log("Could not migrate " + source + ": " + ex.Message); }
        }
    }

    private static void ApplyRemoteUpdate()
    {
        try
        {
            Manifest manifest;
            if (!TryGetManifest(out manifest)) return;
            if (!IsUpdateNeeded(manifest, ReadVersion()))
            {
                Log("Already up to date: " + ReadVersion());
                return;
            }

            foreach (RemoteFile file in manifest.files)
            {
                string outPath = Path.Combine(Target, file.dest.Replace('/', Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(outPath));

                byte[] bytes = DownloadBytes(RawBase + file.name);

                if (!string.IsNullOrEmpty(file.sha256) && Hash(bytes) != file.sha256.ToLowerInvariant())
                    throw new Exception("Hash mismatch: " + file.name);

                File.WriteAllBytes(outPath, bytes);
                Log("Updated " + file.dest);
            }

            File.WriteAllText(Path.Combine(Target, "dist", "version.txt"), manifest.version);
            Log("Remote update installed: " + manifest.version);
        }
        catch (Exception ex)
        {
            Log("Remote update skipped: " + ex.Message);
        }
    }

    private static bool TryGetManifest(out Manifest manifest)
    {
        manifest = null;
        try
        {
            string json = DownloadString(RawBase + "manifest.json");
            manifest = Json.Deserialize<Manifest>(json);
            if (manifest == null || manifest.files == null)
            {
                Log("Manifest did not contain files");
                return false;
            }
            return true;
        }
        catch (Exception ex)
        {
            Log("Manifest fetch failed: " + ex.Message);
            return false;
        }
    }

    private static bool IsUpdateNeeded(Manifest manifest, string local)
    {
        int remoteRev = Revision(manifest.version);
        int localRev = Revision(local);

        if (remoteRev > localRev) return true;
        if (remoteRev < localRev) return false;

        foreach (RemoteFile file in manifest.files)
        {
            string path = Path.Combine(Target, file.dest.Replace('/', Path.DirectorySeparatorChar));
            if (!File.Exists(path)) return true;
            if (Hash(File.ReadAllBytes(path)) != (file.sha256 ?? "").ToLowerInvariant()) return true;
        }

        return false;
    }

    private static string ReadVersion()
    {
        string path = Path.Combine(Target, "dist", "version.txt");
        return File.Exists(path) ? File.ReadAllText(path).Trim() : "";
    }

    private static int Revision(string version)
    {
        Match match = Regex.Match(version ?? "", @"-r(\d+)@");
        return match.Success ? int.Parse(match.Groups[1].Value) : 0;
    }

    private static string DownloadString(string url)
    {
        using (WebClient client = new WebClient())
        {
            client.Headers.Add("User-Agent", "xCord-Updater");
            return client.DownloadString(CacheBust(url));
        }
    }

    private static byte[] DownloadBytes(string url)
    {
        using (WebClient client = new WebClient())
        {
            client.Headers.Add("User-Agent", "xCord-Updater");
            return client.DownloadData(CacheBust(url));
        }
    }

    private static string CacheBust(string url)
    {
        string separator = url.Contains("?") ? "&" : "?";
        return url + separator + "cb=" + DateTime.UtcNow.Ticks;
    }

    private static string Hash(byte[] bytes)
    {
        using (SHA256 sha = SHA256.Create())
            return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
    }

    private static void Patch(bool install, string branch)
    {
        string cli = Path.Combine(Target, "VencordInstallerCli.exe");
        if (!File.Exists(cli)) return;

        string args = install ? "--install -branch " + branch : "--uninstall";
        ProcessStartInfo psi = new ProcessStartInfo(cli, args);
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;
        psi.EnvironmentVariables["VENCORD_USER_DATA_DIR"] = Target;
        psi.EnvironmentVariables["VENCORD_DEV_INSTALL"] = "1";

        using (Process process = Process.Start(psi))
        {
            string output = process.StandardOutput.ReadToEnd();
            string error = process.StandardError.ReadToEnd();
            process.WaitForExit();
            Log("Installer CLI exit " + process.ExitCode + " " + output + " " + error);
        }
    }

    private static void EnsureTasks()
    {
        string exe = InstalledExe;
        RunHidden("schtasks", "/Create /TN " + Quote("xCord Auto Update") + " /TR " + Quote(Quote(exe) + " --update --silent") + " /SC ONLOGON /RL LIMITED /F");
        RunHidden("schtasks", "/Create /TN " + Quote("xCord Update Watcher") + " /TR " + Quote(Quote(exe) + " --watch") + " /SC ONLOGON /RL LIMITED /F");

        string query = Capture("schtasks", "/Query /TN " + Quote("xCord Update Watcher") + " /FO CSV /NH");
        string lower = (query ?? "").ToLowerInvariant();
        if (!lower.Contains("running") && !lower.Contains("en cours"))
            RunHidden("schtasks", "/Run /TN " + Quote("xCord Update Watcher"));
    }

    private static bool KillDiscord()
    {
        foreach (Process process in Process.GetProcessesByName("Discord"))
        {
            try { process.Kill(); }
            catch (Exception ex) { Log("Could not kill Discord process: " + ex.Message); }
        }

        Thread.Sleep(1500);
        if (DiscordIds().Count > 0)
            RunHidden("taskkill", "/F /T /IM Discord.exe");
        Thread.Sleep(1000);

        if (DiscordIds().Count > 0)
        {
            Log("Discord est toujours ouvert");
            return false;
        }

        return true;
    }

    private static HashSet<int> DiscordIds()
    {
        return new HashSet<int>(Process.GetProcessesByName("Discord").Select(p => p.Id));
    }

    private static void LaunchDiscord()
    {
        string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Discord");
        if (!Directory.Exists(root)) return;

        string[] folders = Directory.GetDirectories(root, "app-*").OrderBy(x => x).ToArray();
        for (int i = folders.Length - 1; i >= 0; i--)
        {
            string exe = Path.Combine(folders[i], "Discord.exe");
            if (File.Exists(exe))
            {
                Process.Start(exe);
                return;
            }
        }
    }

    private static int RunHidden(string file, string args)
    {
        ProcessStartInfo psi = new ProcessStartInfo(file, args);
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true;
        psi.RedirectStandardError = true;

        using (Process process = Process.Start(psi))
        {
            string output = process.StandardOutput.ReadToEnd();
            string error = process.StandardError.ReadToEnd();
            process.WaitForExit();
            Log(file + " " + args + " => " + process.ExitCode + " " + output + " " + error);
            return process.ExitCode;
        }
    }

    private static string Capture(string file, string args)
    {
        ProcessStartInfo psi = new ProcessStartInfo(file, args);
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardOutput = true;

        using (Process process = Process.Start(psi))
        {
            string output = process.StandardOutput.ReadToEnd();
            process.WaitForExit();
            return output;
        }
    }

    private static string Quote(string value)
    {
        return "\"" + value.Replace("\"", "\\\"") + "\"";
    }

    private static void Log(string message)
    {
        try
        {
            File.AppendAllText(LogPath, DateTime.Now.ToString("s") + " " + message + Environment.NewLine);
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex.Message);
        }
    }
}

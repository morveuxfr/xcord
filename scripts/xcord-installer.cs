using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

internal static class Program
{
    private const string Repo = "morveuxfr/xcord";
    private const string RawBase = "https://raw.githubusercontent.com/" + Repo + "/main/release/";
    private const string ResourcePrefix = "res_";

    private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
    private static string Target;
    private static string InstalledExe;
    private static string LogPath;

    internal sealed class Manifest
    {
        public string version { get; set; }
        public List<RemoteFile> files { get; set; }
    }

    internal sealed class RemoteFile
    {
        public string name { get; set; }
        public string dest { get; set; }
        public string sha256 { get; set; }
    }

    /// <summary>A Discord release channel and where it lives on this machine.</summary>
    internal sealed class Branch
    {
        public string Id;
        public string Label;
        public string Folder;

        public string Root
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Folder); }
        }

        public bool Installed
        {
            get { return Directory.Exists(Root) && Directory.GetDirectories(Root, "app-*").Length > 0; }
        }
    }

    internal static readonly Branch[] Branches =
    {
        new Branch { Id = "stable", Label = "Discord", Folder = "Discord" },
        new Branch { Id = "ptb", Label = "Discord PTB", Folder = "DiscordPTB" },
        new Branch { Id = "canary", Label = "Discord Canary", Folder = "DiscordCanary" }
    };

    internal static string DefaultTarget
    {
        get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "xCord"); }
    }

    [STAThread]
    private static int Main(string[] args)
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;

        string mode = Has(args, "--uninstall") ? "uninstall"
            : Has(args, "--watch") ? "watch"
            : Has(args, "--update") ? "update"
            : Has(args, "--install") ? "install"
            : "gui";

        bool silent = Has(args, "--no-restart") || Has(args, "--silent");
        string branch = ReadBranch(args);

        SetTarget(ResolveTarget(args));

        try
        {
            switch (mode)
            {
                case "uninstall":
                    Uninstall(branch);
                    break;
                case "watch":
                    Watch(branch);
                    break;
                case "update":
                    ApplyRemoteUpdate();
                    Patch(true, branch);
                    EnsureTasks(branch);
                    break;
                case "install":
                    Install(branch, silent);
                    break;
                default:
                    return RunGui();
            }

            return 0;
        }
        catch (Exception ex)
        {
            Log("FATAL " + ex);
            if (mode == "gui") MessageBox.Show(ex.Message, "xCord", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static void SetTarget(string target)
    {
        Target = target;
        InstalledExe = Path.Combine(Target, "xCordInstaller.exe");
        LogPath = Path.Combine(Target, "installer.log");
        Directory.CreateDirectory(Target);
    }

    private static bool Has(string[] args, string flag)
    {
        return args.Any(a => string.Equals(a, flag, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>Reads "--name value" or "--name=value".</summary>
    private static string ReadOption(string[] args, string name)
    {
        for (int i = 0; i < args.Length; i++)
        {
            if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase))
                return i + 1 < args.Length ? args[i + 1] : null;

            if (args[i].StartsWith(name + "=", StringComparison.OrdinalIgnoreCase))
                return args[i].Substring(name.Length + 1);
        }

        return null;
    }

    private static string ReadBranch(string[] args)
    {
        string value = ReadOption(args, "--branch");
        if (!string.IsNullOrEmpty(value) && Branches.Any(b => b.Id == value.ToLowerInvariant()))
            return value.ToLowerInvariant();

        return Has(args, "--stable") ? "stable"
            : Has(args, "--ptb") ? "ptb"
            : Has(args, "--canary") ? "canary"
            : "auto";
    }

    /// <summary>
    /// Where xCord lives. An explicit --target wins; otherwise a copy already sitting
    /// next to an install keeps using that folder, so a custom location survives updates.
    /// </summary>
    private static string ResolveTarget(string[] args)
    {
        string option = ReadOption(args, "--target");
        if (!string.IsNullOrEmpty(option))
        {
            try { return Path.GetFullPath(option.Trim('"')); }
            catch (Exception ex) { Debug.WriteLine(ex.Message); }
        }

        try
        {
            string here = Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location);
            if (here != null && File.Exists(Path.Combine(here, "dist", "version.txt"))) return here;
        }
        catch (Exception ex)
        {
            Debug.WriteLine(ex.Message);
        }

        return DefaultTarget;
    }

    internal static IEnumerable<Branch> BranchesFor(string branch)
    {
        if (branch == "auto") return Branches.Where(b => b.Installed);
        return Branches.Where(b => b.Id == branch);
    }

    internal static void Install(string branch, bool noRestart)
    {
        Directory.CreateDirectory(Path.Combine(Target, "dist"));
        Directory.CreateDirectory(Path.Combine(Target, "settings"));
        ExtractResources();
        CopySelf();
        RemoveLegacyScripts();
        MigrateDataFolders();
        ApplyRemoteUpdate();
        Patch(true, branch);
        EnsureTasks(branch);

        if (!noRestart && !DiscordIds(branch).Any())
            LaunchDiscord(branch);
    }

    internal static void Uninstall(string branch)
    {
        KillDiscord(branch);
        Patch(false, branch);
        RunHidden("schtasks", "/Delete /TN " + Quote("xCord Auto Update") + " /F");
        RunHidden("schtasks", "/Delete /TN " + Quote("xCord Update Watcher") + " /F");
        Log("Uninstalled; settings kept in " + Target);
    }

    // xCord announces updates inside Discord and the user installs them from there, so the
    // watcher never closes a running client. It only applies updates while Discord is closed.
    private static void Watch(string branch)
    {
        while (true)
        {
            Thread.Sleep(60000);

            Manifest manifest;
            if (!TryGetManifest(out manifest)) continue;
            if (!IsUpdateNeeded(manifest, ReadVersion())) continue;

            if (DiscordIds(branch).Any())
            {
                Log("Update " + manifest.version + " pending: user installs it from Discord");
                Thread.Sleep(240000);
                continue;
            }

            Log("Applying update while Discord is closed: " + manifest.version);
            ApplyRemoteUpdate();
            Patch(true, branch);
            Thread.Sleep(10000);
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

        string args = install ? "--install -branch " + branch : "--uninstall -branch " + branch;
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

    private static void EnsureTasks(string branch)
    {
        // Both tasks carry the install folder and branch so a custom location keeps working.
        string common = Quote(InstalledExe) + " --target " + Quote(Target) + " --branch " + branch;
        RunHidden("schtasks", "/Create /TN " + Quote("xCord Auto Update") + " /TR " + Quote(common + " --update --silent") + " /SC ONLOGON /RL LIMITED /F");
        RunHidden("schtasks", "/Create /TN " + Quote("xCord Update Watcher") + " /TR " + Quote(common + " --watch") + " /SC ONLOGON /RL LIMITED /F");

        string query = Capture("schtasks", "/Query /TN " + Quote("xCord Update Watcher") + " /FO CSV /NH");
        string lower = (query ?? "").ToLowerInvariant();
        if (!lower.Contains("running") && !lower.Contains("en cours"))
            RunHidden("schtasks", "/Run /TN " + Quote("xCord Update Watcher"));
    }

    internal static bool KillDiscord(string branch)
    {
        foreach (Branch target in BranchesFor(branch))
        {
            foreach (Process process in Process.GetProcessesByName(target.Folder))
            {
                try { process.Kill(); }
                catch (Exception ex) { Log("Could not kill " + target.Folder + ": " + ex.Message); }
            }
        }

        Thread.Sleep(1500);
        if (DiscordIds(branch).Any())
        {
            foreach (Branch target in BranchesFor(branch))
                RunHidden("taskkill", "/F /T /IM " + target.Folder + ".exe");
        }
        Thread.Sleep(1000);

        if (DiscordIds(branch).Any())
        {
            Log("Discord is still running");
            return false;
        }

        return true;
    }

    private static List<int> DiscordIds(string branch)
    {
        List<int> ids = new List<int>();
        foreach (Branch target in BranchesFor(branch))
            ids.AddRange(Process.GetProcessesByName(target.Folder).Select(p => p.Id));

        return ids;
    }

    internal static void LaunchDiscord(string branch)
    {
        foreach (Branch target in BranchesFor(branch))
        {
            if (!Directory.Exists(target.Root)) continue;

            string[] folders = Directory.GetDirectories(target.Root, "app-*").OrderBy(x => x).ToArray();
            for (int i = folders.Length - 1; i >= 0; i--)
            {
                string exe = Path.Combine(folders[i], target.Folder + ".exe");
                if (File.Exists(exe))
                {
                    Process.Start(exe);
                    break;
                }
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

    internal static void Log(string message)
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

    private static int RunGui()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (InstallerForm form = new InstallerForm()) Application.Run(form);
        return 0;
    }

    /// <summary>Runs an install or uninstall into the folder the window is showing.</summary>
    internal static void RunFromGui(string target, string branch, bool uninstall)
    {
        SetTarget(target);

        if (uninstall)
        {
            Uninstall(branch);
            return;
        }

        bool wasRunning = DiscordIds(branch).Any();
        if (wasRunning) KillDiscord(branch);

        Install(branch, true);

        if (wasRunning) LaunchDiscord(branch);
    }
}

/// <summary>Setup window: pick the folder and the Discord build, then install.</summary>
internal sealed class InstallerForm : Form
{
    private static readonly Color Background = Color.FromArgb(30, 31, 34);
    private static readonly Color Panel = Color.FromArgb(43, 45, 49);
    private static readonly Color TextPrimary = Color.FromArgb(242, 243, 245);
    private static readonly Color TextMuted = Color.FromArgb(181, 186, 193);
    private static readonly Color Accent = Color.FromArgb(88, 101, 242);
    private static readonly Color Danger = Color.FromArgb(218, 55, 60);

    private readonly TextBox folderBox;
    private readonly List<RadioButton> branchButtons = new List<RadioButton>();
    private readonly Button installButton;
    private readonly Button uninstallButton;
    private readonly Label statusLabel;
    private readonly ProgressBar progress;

    public InstallerForm()
    {
        Text = "xCord";
        ClientSize = new Size(560, 430);
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Background;
        ForeColor = TextPrimary;
        Font = new Font("Segoe UI", 9f);

        Controls.Add(MakeHeader());

        Label folderTitle = MakeSectionTitle("Dossier d'installation", 118);
        Controls.Add(folderTitle);

        folderBox = new TextBox
        {
            Left = 24,
            Top = 142,
            Width = 410,
            Text = Program.DefaultTarget,
            BackColor = Panel,
            ForeColor = TextPrimary,
            BorderStyle = BorderStyle.FixedSingle
        };
        Controls.Add(folderBox);

        Button browse = MakeButton("Parcourir...", 442, 141, 94, Panel);
        browse.Click += OnBrowse;
        Controls.Add(browse);

        Controls.Add(MakeSectionTitle("Version de Discord", 186));
        Controls.Add(BuildBranchList());

        progress = new ProgressBar
        {
            Left = 24,
            Top = 322,
            Width = 512,
            Height = 6,
            Style = ProgressBarStyle.Marquee,
            MarqueeAnimationSpeed = 0,
            Visible = false
        };
        Controls.Add(progress);

        statusLabel = new Label
        {
            Left = 24,
            Top = 338,
            Width = 512,
            Height = 34,
            ForeColor = TextMuted,
            Text = DescribeState()
        };
        Controls.Add(statusLabel);

        installButton = MakeButton("Installer xCord", 24, 380, 170, Accent);
        installButton.ForeColor = Color.White;
        installButton.Click += (s, e) => Run(false);
        Controls.Add(installButton);

        uninstallButton = MakeButton("Désinstaller", 202, 380, 130, Panel);
        uninstallButton.Click += (s, e) => Run(true);
        Controls.Add(uninstallButton);

        Button close = MakeButton("Fermer", 440, 380, 96, Panel);
        close.Click += (s, e) => Close();
        Controls.Add(close);
    }

    private Control MakeHeader()
    {
        Panel header = new Panel { Left = 0, Top = 0, Width = ClientSize.Width, Height = 96, BackColor = Background };

        header.Paint += (s, e) =>
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;

            // the xCord mark: a plate with one squared corner, plus the cross
            Rectangle plate = new Rectangle(24, 24, 48, 48);
            using (GraphicsPath path = new GraphicsPath())
            {
                int r = 20;
                path.AddArc(plate.Left, plate.Top, r, r, 180, 90);
                path.AddArc(plate.Right - r, plate.Top, r, r, 270, 90);
                path.AddLine(plate.Right, plate.Top + r / 2, plate.Right, plate.Bottom);
                path.AddLine(plate.Right, plate.Bottom, plate.Left + r / 2, plate.Bottom);
                path.AddArc(plate.Left, plate.Bottom - r, r, r, 90, 90);
                path.CloseFigure();

                using (SolidBrush brush = new SolidBrush(Color.Black)) g.FillPath(brush, path);
            }

            using (Pen pen = new Pen(Color.White, 6f) { StartCap = LineCap.Round, EndCap = LineCap.Round })
            {
                g.DrawLine(pen, plate.Left + 14, plate.Top + 14, plate.Right - 14, plate.Bottom - 14);
                g.DrawLine(pen, plate.Right - 14, plate.Top + 14, plate.Left + 14, plate.Bottom - 14);
            }
        };

        header.Controls.Add(new Label
        {
            Left = 88,
            Top = 30,
            Width = 300,
            Height = 26,
            Text = "xCord",
            ForeColor = TextPrimary,
            Font = new Font("Segoe UI", 15f, FontStyle.Bold)
        });

        header.Controls.Add(new Label
        {
            Left = 90,
            Top = 56,
            Width = 420,
            Height = 20,
            Text = "Choisis où l'installer et sur quelle version de Discord.",
            ForeColor = TextMuted
        });

        return header;
    }

    private Label MakeSectionTitle(string text, int top)
    {
        return new Label
        {
            Left = 24,
            Top = top,
            Width = 400,
            Height = 18,
            Text = text.ToUpperInvariant(),
            ForeColor = TextMuted,
            Font = new Font("Segoe UI", 8f, FontStyle.Bold)
        };
    }

    private Control BuildBranchList()
    {
        Panel list = new Panel { Left = 24, Top = 208, Width = 512, Height = 104, BackColor = Panel };
        bool selected = false;
        int top = 10;

        foreach (Program.Branch branch in Program.Branches)
        {
            bool installed = branch.Installed;
            RadioButton button = new RadioButton
            {
                Left = 12,
                Top = top,
                Width = 480,
                Height = 26,
                Text = installed ? branch.Label : branch.Label + "   (non détecté)",
                Tag = branch.Id,
                Enabled = installed,
                ForeColor = installed ? TextPrimary : TextMuted,
                BackColor = Panel
            };

            if (installed && !selected)
            {
                button.Checked = true;
                selected = true;
            }

            branchButtons.Add(button);
            list.Controls.Add(button);
            top += 30;
        }

        return list;
    }

    private Button MakeButton(string text, int left, int top, int width, Color background)
    {
        Button button = new Button
        {
            Left = left,
            Top = top,
            Width = width,
            Height = 32,
            Text = text,
            BackColor = background,
            ForeColor = TextPrimary,
            FlatStyle = FlatStyle.Flat,
            UseVisualStyleBackColor = false
        };
        button.FlatAppearance.BorderSize = 0;
        return button;
    }

    private string SelectedBranch()
    {
        RadioButton checkedButton = branchButtons.FirstOrDefault(b => b.Checked);
        return checkedButton != null ? (string) checkedButton.Tag : null;
    }

    private string DescribeState()
    {
        if (!Program.Branches.Any(b => b.Installed))
            return "Aucune installation de Discord trouvée. Installe Discord, puis relance cette fenêtre.";

        return "Prêt. xCord se met ensuite à jour tout seul depuis Discord, sans relancer cet installateur.";
    }

    private void OnBrowse(object sender, EventArgs e)
    {
        using (FolderBrowserDialog dialog = new FolderBrowserDialog())
        {
            dialog.Description = "Dossier d'installation de xCord";
            dialog.ShowNewFolderButton = true;

            if (Directory.Exists(folderBox.Text)) dialog.SelectedPath = folderBox.Text;
            if (dialog.ShowDialog(this) == DialogResult.OK) folderBox.Text = dialog.SelectedPath;
        }
    }

    private void SetBusy(bool busy, string message)
    {
        installButton.Enabled = !busy;
        uninstallButton.Enabled = !busy;
        progress.Visible = busy;
        progress.MarqueeAnimationSpeed = busy ? 30 : 0;
        statusLabel.ForeColor = TextMuted;
        statusLabel.Text = message;
    }

    private void Run(bool uninstall)
    {
        string branch = SelectedBranch();
        if (branch == null)
        {
            statusLabel.ForeColor = Danger;
            statusLabel.Text = "Choisis d'abord une version de Discord.";
            return;
        }

        string target = folderBox.Text.Trim();
        if (target.Length == 0)
        {
            statusLabel.ForeColor = Danger;
            statusLabel.Text = "Indique un dossier d'installation.";
            return;
        }

        try
        {
            target = Path.GetFullPath(target);
        }
        catch (Exception ex)
        {
            statusLabel.ForeColor = Danger;
            statusLabel.Text = "Dossier invalide : " + ex.Message;
            return;
        }

        string label = Program.Branches.First(b => b.Id == branch).Label;
        SetBusy(true, (uninstall ? "Désinstallation de xCord sur " : "Installation de xCord sur ") + label + "...");

        Thread worker = new Thread(() =>
        {
            string error = null;
            try
            {
                Program.RunFromGui(target, branch, uninstall);
            }
            catch (Exception ex)
            {
                error = ex.Message;
                Program.Log("GUI " + (uninstall ? "uninstall" : "install") + " failed: " + ex);
            }

            BeginInvoke((MethodInvoker) (() =>
            {
                SetBusy(false, "");
                if (error != null)
                {
                    statusLabel.ForeColor = Danger;
                    statusLabel.Text = "Échec : " + error;
                    return;
                }

                statusLabel.ForeColor = TextPrimary;
                statusLabel.Text = uninstall
                    ? "xCord a été retiré de " + label + ". Tes réglages sont conservés."
                    : "xCord est installé sur " + label + ". Discord redémarre avec xCord actif.";
            }));
        });

        worker.IsBackground = true;
        worker.SetApartmentState(ApartmentState.STA);
        worker.Start();
    }
}

// The installer of xCord Phoenix, in one file: installs, updates and uninstalls for the current user,
// without administrator rights. Compiled by scripts/buildPhoenixInstaller.mjs.
//   --silent              no window: installs, or updates, without starting xCord
//   --uninstall           what Windows runs from its list of installed apps (with --silent: no window)
//
// It shares %LOCALAPPDATA%\xCord with the mod for the official client: only the files named here are its own.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Installer xCord")]
[assembly: AssemblyProduct("xCord")]

internal static class Setup
{
    private const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\xCord Phoenix";
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string RunName = "xCord Phoenix"; // same as phoenix/src/shell.rs
    private const string WebView2Client = @"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
    private const string WebView2Url = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"; // Microsoft's own small installer

    private static readonly string Target = Path.Combine(Environment.GetEnvironmentVariable("LOCALAPPDATA"), "xCord");
    internal static readonly string Exe = Path.Combine(Target, "xcord-phoenix.exe");
    private static readonly string Self = Path.Combine(Target, "xCord-Setup.exe");
    private static readonly string Data = Path.Combine(Target, "phoenix");
    private static readonly string Extension = Path.Combine(Data, "extensions", "xcord");
    private static readonly string Work = Path.Combine(Data, "setup");

    [STAThread]
    private static int Main(string[] args)
    {
        bool uninstall = args.Contains("--uninstall"), silent = args.Contains("--silent");
        string me = Assembly.GetExecutingAssembly().Location;

        // A running exe cannot delete itself: go on from a copy.
        if (uninstall && string.Equals(me, Self, StringComparison.OrdinalIgnoreCase))
        {
            string copy = Path.Combine(Path.GetTempPath(), "xCord-Setup-" + Guid.NewGuid().ToString("N") + ".exe");
            File.Copy(me, copy);
            Process.Start(copy, string.Join(" ", args));
            return 0;
        }

        bool first;
        using (new Mutex(true, @"Local\xcord-phoenix-setup", out first))
        {
            if (silent)
            {
                try
                {
                    if (!first) return 1;
                    if (uninstall) Uninstall(false, delegate { });
                    else Install(HasShortcut(Environment.SpecialFolder.DesktopDirectory), StartsWithWindows, delegate { });
                    return 0;
                }
                catch (Exception) { return 1; }
            }

            if (!first) return 0;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupForm(uninstall));
            return 0;
        }
    }

    internal static bool Installed { get { return File.Exists(Exe); } }

    internal static void Install(bool desktop, bool autostart, Action<string, int> report)
    {
        if (!Environment.Is64BitOperatingSystem) throw new Exception("xCord a besoin d'un Windows 64 bits.");

        report("Vérification de Windows…", 5);
        if (!HasWebView2)
        {
            report("Installation de WebView2 (Microsoft)…", 10);
            InstallWebView2();
        }

        report("Préparation des fichiers…", 30);
        Remove(Work);
        Unpack();

        report("Fermeture de xCord…", 60);
        CloseXcord();

        report("Copie des fichiers…", 70);
        Swap();
        // An older update waiting to be applied would undo this one at the next start.
        Remove(Path.Combine(Data, "update"));

        report("Raccourcis…", 90);
        string me = Assembly.GetExecutingAssembly().Location;
        if (!string.Equals(me, Self, StringComparison.OrdinalIgnoreCase)) File.Copy(me, Self, true);
        AddShortcut(Environment.SpecialFolder.Programs);
        if (desktop) AddShortcut(Environment.SpecialFolder.DesktopDirectory);
        else RemoveShortcut(Environment.SpecialFolder.DesktopDirectory);
        SetStartsWithWindows(autostart);
        Register();
        report("Terminé.", 100);
    }

    internal static void Uninstall(bool everything, Action<string, int> report)
    {
        report("Fermeture de xCord…", 20);
        CloseXcord();

        report("Suppression des fichiers…", 50);
        Remove(Exe);
        Remove(Exe + ".old");
        Remove(Exe + ".new");
        // The profile holds the login and the settings.
        if (everything) Remove(Data);
        else foreach (string name in new[] { "extensions", "update", "setup" }) Remove(Path.Combine(Data, name));

        report("Raccourcis…", 80);
        RemoveShortcut(Environment.SpecialFolder.Programs);
        RemoveShortcut(Environment.SpecialFolder.DesktopDirectory);
        if (StartsWithWindows) SetStartsWithWindows(false);
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
        Remove(Self);
        if (Directory.Exists(Target) && !Directory.EnumerateFileSystemEntries(Target).Any()) Directory.Delete(Target);
        report("Terminé.", 100);
    }

    private static void Unpack()
    {
        using (Stream package = Assembly.GetExecutingAssembly().GetManifestResourceStream("package"))
        using (ZipArchive zip = new ZipArchive(package, ZipArchiveMode.Read))
        {
            foreach (ZipArchiveEntry entry in zip.Entries.Where(e => e.Name != ""))
            {
                string path = Path.Combine(Work, entry.FullName.Replace('/', Path.DirectorySeparatorChar));
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                using (Stream input = entry.Open())
                using (FileStream output = File.Create(path))
                    input.CopyTo(output);
            }
        }
    }

    /// <summary>Puts the new files in place, or leaves the previous version as it was.</summary>
    private static void Swap()
    {
        string oldExtension = Path.Combine(Work, "old-extension"), oldExe = Path.Combine(Work, "old.exe");
        Directory.CreateDirectory(Path.GetDirectoryName(Extension));
        try
        {
            if (Directory.Exists(Extension)) Patiently(() => Directory.Move(Extension, oldExtension));
            if (File.Exists(Exe)) Patiently(() => File.Move(Exe, oldExe));
            Patiently(() => Directory.Move(Path.Combine(Work, "extension"), Extension));
            Patiently(() => File.Move(Path.Combine(Work, "xcord-phoenix.exe"), Exe));
        }
        catch
        {
            if (Directory.Exists(oldExtension))
            {
                Remove(Extension);
                Directory.Move(oldExtension, Extension);
            }
            if (File.Exists(oldExe))
            {
                Remove(Exe);
                File.Move(oldExe, Exe);
            }
            throw;
        }
        try { Remove(Work); }
        catch (IOException) { } // leftovers of the previous version, removed next time
        catch (UnauthorizedAccessException) { }
    }

    /// <summary>The browser processes of xCord, or an antivirus, can hold files for a moment.</summary>
    private static void Patiently(Action action)
    {
        for (int attempt = 1; ; attempt++)
        {
            try
            {
                action();
                return;
            }
            catch (Exception error)
            {
                if (attempt == 40 || !(error is IOException || error is UnauthorizedAccessException)) throw;
                Thread.Sleep(250);
            }
        }
    }

    private static void Remove(string path)
    {
        Patiently(() =>
        {
            if (File.Exists(path)) File.Delete(path);
            else if (Directory.Exists(path)) Directory.Delete(path, true);
        });
    }

    /// <summary>Only the xCord of this folder. Its close button hides it, so there is no gentler way.</summary>
    private static void CloseXcord()
    {
        foreach (Process process in Process.GetProcessesByName("xcord-phoenix"))
        {
            using (process)
            {
                try
                {
                    if (!string.Equals(process.MainModule.FileName, Exe, StringComparison.OrdinalIgnoreCase)) continue;
                    process.Kill();
                    process.WaitForExit(5000);
                }
                catch (System.ComponentModel.Win32Exception) { } // another user's
                catch (InvalidOperationException) { } // already gone
            }
        }
    }

    private static bool HasWebView2
    {
        get
        {
            using (RegistryKey machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, RegistryView.Registry32))
            using (RegistryKey all = machine.OpenSubKey(@"SOFTWARE\" + WebView2Client))
            using (RegistryKey user = Registry.CurrentUser.OpenSubKey(@"Software\" + WebView2Client))
                return new[] { all, user }.Any(key => key != null && !new[] { "", "0.0.0.0" }.Contains(key.GetValue("pv", "") as string));
        }
    }

    private static void InstallWebView2()
    {
        string file = Path.Combine(Path.GetTempPath(), "xCord-WebView2-" + Guid.NewGuid().ToString("N") + ".exe");
        try
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            using (WebClient client = new WebClient()) client.DownloadFile(WebView2Url, file);
            using (Process process = Process.Start(file, "/silent /install")) process.WaitForExit();
        }
        catch (WebException) { }
        finally { File.Delete(file); }
        if (!HasWebView2) throw new Exception("WebView2, le composant de Microsoft qui affiche Discord, n'a pas pu être installé. Vérifie ta connexion et réessaie.");
    }

    private static string ShortcutPath(Environment.SpecialFolder folder)
    {
        return Path.Combine(Environment.GetFolderPath(folder), "xCord.lnk");
    }

    private static dynamic Shortcut(Environment.SpecialFolder folder)
    {
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        return shell.CreateShortcut(ShortcutPath(folder));
    }

    internal static bool HasShortcut(Environment.SpecialFolder folder)
    {
        return File.Exists(ShortcutPath(folder)) && string.Equals((string) Shortcut(folder).TargetPath, Exe, StringComparison.OrdinalIgnoreCase);
    }

    private static void AddShortcut(Environment.SpecialFolder folder)
    {
        dynamic link = Shortcut(folder);
        link.TargetPath = Exe;
        link.WorkingDirectory = Target;
        link.Save();
    }

    private static void RemoveShortcut(Environment.SpecialFolder folder)
    {
        if (HasShortcut(folder)) File.Delete(ShortcutPath(folder));
    }

    internal static bool StartsWithWindows
    {
        get
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKey))
            {
                string command = key == null ? null : key.GetValue(RunName) as string;
                return command != null && command.IndexOf(Exe, StringComparison.OrdinalIgnoreCase) >= 0;
            }
        }
    }

    private static void SetStartsWithWindows(bool on)
    {
        if (on == StartsWithWindows) return;
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(RunKey))
        {
            if (on) key.SetValue(RunName, "\"" + Exe + "\" --hidden");
            else key.DeleteValue(RunName, false);
        }
    }

    /// <summary>The entry in Windows' list of installed apps. Without a version: xCord then updates itself.</summary>
    private static void Register()
    {
        long bytes = new FileInfo(Exe).Length + new FileInfo(Self).Length
            + new DirectoryInfo(Extension).EnumerateFiles("*", SearchOption.AllDirectories).Sum(file => file.Length);
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            key.SetValue("DisplayName", "xCord");
            key.SetValue("DisplayIcon", Exe + ",0");
            key.SetValue("Publisher", "xCord");
            key.SetValue("URLInfoAbout", "https://github.com/morveuxfr/xcord");
            key.SetValue("InstallLocation", Target);
            key.SetValue("UninstallString", "\"" + Self + "\" --uninstall");
            key.SetValue("QuietUninstallString", "\"" + Self + "\" --uninstall --silent");
            key.SetValue("EstimatedSize", (int) (bytes / 1024), RegistryValueKind.DWord);
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }
}

internal sealed class SetupForm : Form
{
    private static readonly Color Surface = Color.FromArgb(30, 31, 34);
    private static readonly Color Raised = Color.FromArgb(43, 45, 49);
    private static readonly Color TextPrimary = Color.FromArgb(242, 243, 245);
    private static readonly Color TextMuted = Color.FromArgb(181, 186, 193);
    private static readonly Color Accent = Color.FromArgb(88, 101, 242);
    private static readonly Color Danger = Color.FromArgb(218, 55, 60);

    private readonly Label title;
    private readonly Label message;
    private readonly CheckBox first;
    private readonly CheckBox second;
    private readonly ProgressBar progress;
    private readonly Button main;
    private readonly Button remove;
    private readonly Button close;
    private bool uninstalling;
    private bool busy;
    private bool done;

    public SetupForm(bool uninstall)
    {
        SuspendLayout();
        AutoScaleDimensions = new SizeF(96, 96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(480, 300);
        Text = "Installer xCord";
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Surface;
        ForeColor = TextPrimary;
        Font = new Font("Segoe UI", 9.75f);

        Bitmap logo = new Bitmap(Assembly.GetExecutingAssembly().GetManifestResourceStream("logo"));
        Icon = Icon.FromHandle(logo.GetHicon());
        Controls.Add(new PictureBox { Image = logo, SizeMode = PictureBoxSizeMode.Zoom, Bounds = new Rectangle(24, 24, 56, 56) });

        title = new Label { Bounds = new Rectangle(94, 24, 362, 32), Font = new Font("Segoe UI", 15f, FontStyle.Bold) };
        message = new Label { Bounds = new Rectangle(96, 56, 360, 62), ForeColor = TextMuted };
        first = new CheckBox { Bounds = new Rectangle(96, 130, 360, 26) };
        second = new CheckBox { Bounds = new Rectangle(96, 160, 360, 26) };
        progress = new ProgressBar { Bounds = new Rectangle(24, 206, 432, 8), Visible = false };
        main = MakeButton(24, 160);
        remove = MakeButton(192, 116);
        remove.Text = "Désinstaller";
        close = MakeButton(356, 100);
        Controls.AddRange(new Control[] { title, message, first, second, progress, main, remove, close });

        main.Click += (s, e) => { if (done) OpenXcord(); else Run(); };
        remove.Click += (s, e) => ShowUninstall();
        close.Click += (s, e) => Close();
        FormClosing += (s, e) => e.Cancel = busy;
        AcceptButton = main;
        CancelButton = close;

        if (uninstall) ShowUninstall();
        else ShowInstall();
        ResumeLayout(false);
        PerformAutoScale();
    }

    private static Button MakeButton(int left, int width)
    {
        Button button = new Button
        {
            Bounds = new Rectangle(left, 244, width, 34),
            BackColor = Raised,
            FlatStyle = FlatStyle.Flat,
            UseVisualStyleBackColor = false
        };
        button.FlatAppearance.BorderSize = 0;
        return button;
    }

    private void ShowInstall()
    {
        bool update = Setup.Installed;
        title.Text = update ? "Mettre à jour xCord" : "Installer xCord";
        message.Text = update
            ? "xCord est déjà installé. Ta connexion et tes réglages sont gardés. S'il est ouvert, il sera fermé."
            : "Discord en version légère, avec les fonctions de xCord. Pas besoin d'être administrateur.";
        first.Text = "Raccourci sur le Bureau";
        first.Checked = !update || Setup.HasShortcut(Environment.SpecialFolder.DesktopDirectory);
        second.Text = "Lancer xCord au démarrage de Windows";
        second.Checked = Setup.StartsWithWindows;
        main.Text = update ? "Mettre à jour" : "Installer";
        main.BackColor = Accent;
        remove.Visible = update;
        close.Text = "Annuler";
    }

    private void ShowUninstall()
    {
        uninstalling = true;
        Text = "Désinstaller xCord";
        title.Text = "Désinstaller xCord";
        message.Text = "xCord sera fermé et retiré de ce PC. Ton compte Discord n'est pas touché.";
        message.ForeColor = TextMuted;
        first.Text = "Supprimer aussi ma connexion et mes réglages";
        first.Checked = false;
        second.Visible = false;
        main.Text = "Désinstaller";
        main.BackColor = Danger;
        remove.Visible = false;
        close.Text = "Annuler";
    }

    private void Run()
    {
        bool a = first.Checked, b = second.Checked;
        SetBusy(true);
        Thread worker = new Thread(() =>
        {
            Exception error = null;
            Action<string, int> report = (text, percent) => BeginInvoke((MethodInvoker) (() =>
            {
                message.Text = text;
                progress.Value = percent;
            }));
            try
            {
                if (uninstalling) Setup.Uninstall(a, report);
                else Setup.Install(a, b, report);
            }
            catch (Exception ex) { error = ex; }
            BeginInvoke((MethodInvoker) (() => Finish(error)));
        });
        worker.IsBackground = true;
        worker.SetApartmentState(ApartmentState.STA); // for the shortcuts
        worker.Start();
    }

    private void SetBusy(bool on)
    {
        busy = on;
        progress.Visible = on;
        progress.Value = 0;
        message.ForeColor = TextMuted;
        foreach (Control control in new Control[] { first, second, main, remove, close }) control.Enabled = !on;
    }

    private void Finish(Exception error)
    {
        SetBusy(false);
        if (error != null)
        {
            message.ForeColor = Color.FromArgb(255, 140, 140);
            message.Text = error is IOException || error is UnauthorizedAccessException
                ? "Un fichier de xCord est encore utilisé. Quitte xCord (clic droit sur son icône près de l'horloge), puis réessaie."
                : error.Message;
            main.Text = "Réessayer";
            return;
        }

        first.Visible = second.Visible = remove.Visible = false;
        close.Text = "Fermer";
        done = true;
        if (uninstalling)
        {
            title.Text = "xCord est désinstallé";
            message.Text = first.Checked ? "Il ne reste rien de xCord sur ce PC." : "Ta connexion et tes réglages sont gardés, au cas où tu le réinstalles.";
            main.Visible = false;
            AcceptButton = close;
            return;
        }
        title.Text = "xCord est installé";
        message.Text = "Tu le retrouves dans le menu Démarrer. Pour l'enlever un jour : Paramètres de Windows, Applications.";
        main.Text = "Ouvrir xCord";
        main.Focus();
    }

    private void OpenXcord()
    {
        Process.Start(Setup.Exe);
        Close();
    }
}

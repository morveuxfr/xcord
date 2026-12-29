// The installer of Vyx, in one file: adds it to the official Discord, updates it and removes it,
// for the current user and without administrator rights. Compiled by scripts/buildInstaller.mjs.
//   --silent              no window: installs, or updates
//   --uninstall           what Windows runs from its list of installed apps (with --silent: no window)
//
// How Vyx gets into Discord: resources\app.asar is renamed _app.asar, and a tiny app.asar that loads
// Vyx takes its place. Vyx starts the original itself, and follows Discord's own updates
// (see src/main/patcher.ts and persistAfterDiscordUpdates.ts).

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Shell;
using Microsoft.Win32;

[assembly: AssemblyTitle("Installer Vyx")]
[assembly: AssemblyProduct("Vyx")]

internal static class Setup
{
    private const string UninstallKeys = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\";
    private const string UninstallKey = UninstallKeys + "xCord";
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string Phoenix = "xCord Phoenix"; // the separate application Vyx used to be
    private const long StubLimit = 64 * 1024; // Discord's own app.asar is several megabytes

    private static readonly string Local = Environment.GetEnvironmentVariable("LOCALAPPDATA");
    private static readonly string Target = Path.Combine(Local, "xCord");
    private static readonly string Dist = Path.Combine(Target, "dist");
    private static readonly string Work = Path.Combine(Target, "setup");
    private static readonly string Self = Path.Combine(Target, "xCord-Setup.exe");
    private static readonly string Settings = Path.Combine(Environment.GetEnvironmentVariable("APPDATA"), "xCord");
    private static readonly string PhoenixExe = Path.Combine(Target, "xcord-phoenix.exe");
    private static readonly string PhoenixData = Path.Combine(Target, "phoenix");

    /// <summary>Every Discord there is: its folder, which is also its program, and its name for people.</summary>
    private static readonly Dictionary<string, string> Channels = new Dictionary<string, string>
    {
        { "Discord", "Discord" },
        { "DiscordPTB", "Discord PTB" },
        { "DiscordCanary", "Discord Canary" },
        { "DiscordDevelopment", "Discord Development" }
    };
    private static readonly HashSet<string> WereOpen = new HashSet<string>();

    [STAThread]
    private static int Main(string[] args)
    {
        bool uninstall = args.Contains("--uninstall"), silent = args.Contains("--silent");
        string me = Assembly.GetExecutingAssembly().Location;

        // A running exe cannot delete itself: go on from a copy.
        if (uninstall && string.Equals(me, Self, StringComparison.OrdinalIgnoreCase))
        {
            string copy = Path.Combine(Path.GetTempPath(), "Vyx-Setup-" + Guid.NewGuid().ToString("N") + ".exe");
            File.Copy(me, copy);
            Process.Start(copy, string.Join(" ", args));
            return 0;
        }

        bool first;
        using (new Mutex(true, @"Local\xcord-setup", out first))
        {
            if (silent)
            {
                try
                {
                    if (!first) return 1;
                    if (uninstall) Uninstall(false, delegate { });
                    else Install(false, delegate { });
                    return 0;
                }
                catch (Exception) { return 1; }
            }

            if (!first) return 0;
            ShowWindow(uninstall);
            return 0;
        }
    }

    /// <summary>Apart, so that a silent run never loads WPF.</summary>
    private static void ShowWindow(bool uninstall)
    {
        new Application().Run(new SetupWindow(uninstall));
    }

    internal static bool Installed { get { return File.Exists(Path.Combine(Dist, "patcher.js")); } }
    internal static bool HasPhoenix { get { return File.Exists(PhoenixExe); } }

    /// <summary>The names of the Discords of this PC.</summary>
    internal static List<string> Found { get { return Channels.Where(c => ResourceFolders(c.Key).Any()).Select(c => c.Value).ToList(); } }
    /// <summary>Those that Vyx is not in: installed after it, or repaired by Discord.</summary>
    internal static List<string> Without
    {
        get { return Channels.Where(c => ResourceFolders(c.Key).Any(folder => IsDiscords(Path.Combine(folder, "app.asar")))).Select(c => c.Value).ToList(); }
    }
    /// <summary>"r52", or null when unknown.</summary>
    internal static string InstalledVersion
    {
        get
        {
            try { return ShortVersion(File.ReadAllText(Path.Combine(Dist, "version.txt"))); }
            catch (IOException) { return null; }
            catch (UnauthorizedAccessException) { return null; }
        }
    }
    internal static string PackageVersion
    {
        get
        {
            using (Stream package = Assembly.GetExecutingAssembly().GetManifestResourceStream("package"))
            using (ZipArchive zip = new ZipArchive(package, ZipArchiveMode.Read))
            using (StreamReader reader = new StreamReader(zip.GetEntry("version.txt").Open()))
                return ShortVersion(reader.ReadToEnd());
        }
    }

    private static string ShortVersion(string version)
    {
        Match match = Regex.Match(version, @"-(r\d+)@");
        return match.Success ? match.Groups[1].Value : null;
    }

    internal static void Install(bool removePhoenix, Action<string, int> report)
    {
        report("Recherche de Discord…", 5);
        List<string> folders = ResourceFolders().ToList();
        if (folders.Count == 0) throw new Exception("Discord n'est pas installé sur ce PC. Installe-le depuis discord.com, puis réessaie.");

        report("Préparation des fichiers…", 20);
        Remove(Work);
        Unpack();

        report("Fermeture de Discord…", 40);
        CloseDiscord();
        RemoveOldTools();

        report("Ajout de Vyx à Discord…", 60);
        Stack<Action> undo = new Stack<Action>();
        try
        {
            Replace(Path.Combine(Work, "dist"), Dist, undo);
            foreach (string folder in folders) Patch(folder, undo);
        }
        catch
        {
            while (undo.Count > 0) undo.Pop()();
            throw;
        }

        if (removePhoenix)
        {
            report("Retrait de Phoenix…", 80);
            RemovePhoenix();
        }

        report("Enregistrement…", 90);
        string me = Assembly.GetExecutingAssembly().Location;
        if (!string.Equals(me, Self, StringComparison.OrdinalIgnoreCase)) File.Copy(me, Self, true);
        Register();
        try { Remove(Work); }
        catch (IOException) { } // leftovers of the previous version, removed next time
        catch (UnauthorizedAccessException) { }
        report("Terminé.", 100);
    }

    internal static void Uninstall(bool everything, Action<string, int> report)
    {
        report("Fermeture de Discord…", 20);
        CloseDiscord();
        RemoveOldTools();

        report("Remise en place de Discord…", 50);
        foreach (string folder in ResourceFolders().ToList())
        {
            string app = Path.Combine(folder, "app.asar"), original = Path.Combine(folder, "_app.asar");
            if (!File.Exists(original) || IsDiscords(app)) continue;
            Remove(app);
            Patiently(() => File.Move(original, app));
        }

        report("Suppression des fichiers…", 80);
        Remove(Dist);
        Remove(Work);
        if (everything) Remove(Settings);
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKey, false);
        Remove(Self);
        if (Directory.Exists(Target) && !Directory.EnumerateFileSystemEntries(Target).Any()) Directory.Delete(Target);
        report("Terminé.", 100);
    }

    private static IEnumerable<string> ResourceFolders()
    {
        return Channels.Keys.SelectMany(ResourceFolders);
    }

    /// <summary>Every installed version: the launcher picks one of them.</summary>
    private static IEnumerable<string> ResourceFolders(string channel)
    {
        string root = Path.Combine(Local, channel);
        if (!Directory.Exists(root)) return new string[0];
        return Directory.GetDirectories(root, "app-*")
            .Select(version => Path.Combine(version, "resources"))
            .Where(folder => File.Exists(Path.Combine(folder, "app.asar")) || File.Exists(Path.Combine(folder, "_app.asar")));
    }

    private static bool IsDiscords(string asar)
    {
        return File.Exists(asar) && new FileInfo(asar).Length > StubLimit;
    }

    private static void Patch(string folder, Stack<Action> undo)
    {
        string app = Path.Combine(folder, "app.asar"), original = Path.Combine(folder, "_app.asar");
        if (IsDiscords(app))
        {
            // Discord repaired itself: its file is the good one, the copy next to it is old.
            Remove(original);
            Patiently(() => File.Move(app, original));
            undo.Push(() => { Remove(app); File.Move(original, app); });
        }
        else if (!IsDiscords(original))
        {
            throw new Exception("Les fichiers de Discord sont abîmés. Réinstalle Discord depuis discord.com, puis réessaie.");
        }
        else if (File.Exists(app))
        {
            byte[] before = File.ReadAllBytes(app);
            undo.Push(() => File.WriteAllBytes(app, before));
        }
        Patiently(() => File.WriteAllBytes(app, Stub()));
    }

    /// <summary>An asar archive of two files: index.js, which loads Vyx, and package.json.</summary>
    private static byte[] Stub()
    {
        string path = Path.Combine(Dist, "patcher.js").Replace("\\", "\\\\");
        byte[] index = Encoding.UTF8.GetBytes("require(\"" + path + "\")");
        byte[] package = Encoding.UTF8.GetBytes("{\n \"name\": \"discord\",\n \"main\": \"index.js\"\n}");
        byte[] header = Encoding.UTF8.GetBytes("{\"files\":{\"index.js\":{\"size\":" + index.Length + ",\"offset\":\"0\"},\"package.json\":{\"size\":" + package.Length + ",\"offset\":\"" + index.Length + "\"}}}");
        int padded = (header.Length + 3) / 4 * 4;

        using (MemoryStream stream = new MemoryStream())
        using (BinaryWriter writer = new BinaryWriter(stream))
        {
            writer.Write(4);
            writer.Write(padded + 8);
            writer.Write(padded + 4);
            writer.Write(header.Length);
            writer.Write(header);
            writer.Write(new byte[padded - header.Length]);
            writer.Write(index);
            writer.Write(package);
            return stream.ToArray();
        }
    }

    private static void Replace(string source, string dest, Stack<Action> undo)
    {
        string old = Path.Combine(Work, "old-dist");
        if (Directory.Exists(dest))
        {
            Patiently(() => Directory.Move(dest, old));
            undo.Push(() => Directory.Move(old, dest));
        }
        Patiently(() => Directory.Move(source, dest));
        undo.Push(() => Remove(dest));
    }

    private static void Unpack()
    {
        using (Stream package = Assembly.GetExecutingAssembly().GetManifestResourceStream("package"))
        using (ZipArchive zip = new ZipArchive(package, ZipArchiveMode.Read))
        {
            foreach (ZipArchiveEntry entry in zip.Entries.Where(e => e.Name != ""))
            {
                string path = Path.Combine(Work, "dist", entry.Name);
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                using (Stream input = entry.Open())
                using (FileStream output = File.Create(path))
                    input.CopyTo(output);
            }
        }
    }

    /// <summary>Discord, or an antivirus, can hold files for a moment.</summary>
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

    private static void CloseDiscord()
    {
        foreach (string name in Channels.Keys)
            if (Close(name, Path.Combine(Local, name) + "\\")) WereOpen.Add(name);
    }

    /// <summary>Only the programs of that folder. Discord's close button hides it, so there is no gentler way.</summary>
    private static bool Close(string name, string folder)
    {
        bool closed = false;
        foreach (Process process in Process.GetProcessesByName(name))
        {
            using (process)
            {
                try
                {
                    if (!process.MainModule.FileName.StartsWith(folder, StringComparison.OrdinalIgnoreCase)) continue;
                    process.Kill();
                    closed = true;
                    process.WaitForExit(5000);
                }
                catch (System.ComponentModel.Win32Exception) { } // another user's, or closing with its parent
                catch (InvalidOperationException) { } // already gone
            }
        }
        return closed;
    }

    /// <summary>Earlier installers left two scheduled tasks and a program running all the time. Vyx now updates itself.</summary>
    private static void RemoveOldTools()
    {
        string old = Path.Combine(Target, "xCordInstaller.exe");
        if (File.Exists(old))
        {
            foreach (string task in new[] { "xCord Auto Update", "xCord Update Watcher" })
            {
                ProcessStartInfo info = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "schtasks.exe"), "/Delete /F /TN \"" + task + "\"") { UseShellExecute = false, CreateNoWindow = true };
                using (Process process = Process.Start(info)) process.WaitForExit(10000);
            }
            Close("xCordInstaller", Target + "\\");
            Remove(old); // Windows can refuse to delete a task: without its program, it does nothing
        }
        Remove(Path.Combine(Target, "VencordInstallerCli.exe"));
    }

    /// <summary>Its login and settings stay in phoenix\profile.</summary>
    private static void RemovePhoenix()
    {
        Close("xcord-phoenix", Target + "\\");
        foreach (string path in new[] { PhoenixExe, PhoenixExe + ".old", PhoenixExe + ".new" }) Remove(path);
        foreach (string name in new[] { "extensions", "update", "setup" }) Remove(Path.Combine(PhoenixData, name));

        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        foreach (Environment.SpecialFolder folder in new[] { Environment.SpecialFolder.Programs, Environment.SpecialFolder.DesktopDirectory })
        {
            string link = Path.Combine(Environment.GetFolderPath(folder), "xCord.lnk");
            if (File.Exists(link) && string.Equals((string) shell.CreateShortcut(link).TargetPath, PhoenixExe, StringComparison.OrdinalIgnoreCase)) File.Delete(link);
        }
        using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKey, true))
            if (key != null) key.DeleteValue(Phoenix, false);
        Registry.CurrentUser.DeleteSubKeyTree(UninstallKeys + Phoenix, false);
    }

    /// <summary>What to open again: the Discords that were open, else the first one.</summary>
    private static List<string> ToOpen
    {
        get
        {
            List<string> present = Channels.Keys.Where(name => Launcher(name) != null).ToList(), open = present.Where(WereOpen.Contains).ToList();
            return open.Count > 0 ? open : present.Take(1).ToList();
        }
    }
    internal static string OpenLabel { get { return "Ouvrir " + (ToOpen.Count == 1 ? Channels[ToOpen[0]] : "Discord"); } }

    internal static void OpenDiscord()
    {
        foreach (string name in ToOpen) Process.Start(Launcher(name), "--processStart " + name + ".exe");
    }

    private static string Launcher(string name)
    {
        return new[] { name + ".exe", "Update.exe" }.Select(file => Path.Combine(Local, name, file)).FirstOrDefault(File.Exists);
    }

    /// <summary>The entry in Windows' list of installed apps. Without a version: Vyx then updates itself.</summary>
    private static void Register()
    {
        long bytes = new FileInfo(Self).Length + new DirectoryInfo(Dist).EnumerateFiles().Sum(file => file.Length);
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(UninstallKey))
        {
            key.SetValue("DisplayName", "Vyx");
            key.SetValue("DisplayIcon", Self + ",0");
            key.SetValue("Publisher", "Vyx");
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

/// <summary>The window, laid out in xcord-installer.xaml.</summary>
internal sealed class SetupWindow : Window
{
    /// <summary>How much of the logo is lit, from 0 to 100.</summary>
    private static readonly DependencyProperty LevelProperty = DependencyProperty.Register("Level", typeof(double), typeof(SetupWindow),
        new PropertyMetadata(100.0, (window, e) => ((SetupWindow) window).ShowLevel((double) e.NewValue)));

    private static readonly Brush White = Frozen(0xF4, 0xF4, 0xF5);
    private static readonly Brush Black = Frozen(0x11, 0x12, 0x14);
    private static readonly Brush Red = Frozen(0xDA, 0x37, 0x3C);
    private static readonly bool Animated = SystemParameters.ClientAreaAnimation;

    private readonly TextBlock heading, message, note, percent;
    private readonly CheckBox option;
    private readonly Button main, second, quit;
    private readonly FrameworkElement words, buttons;
    private readonly Canvas lit;
    private readonly System.Windows.Shapes.Path[] parts;
    private readonly string version = Setup.PackageVersion;
    private Action onMain, onSecond;
    private bool uninstalling, busy;

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    public SetupWindow(bool uninstall)
    {
        Assembly assembly = Assembly.GetExecutingAssembly();
        FrameworkElement root;
        using (Stream layout = assembly.GetManifestResourceStream("window")) root = (FrameworkElement) XamlReader.Load(layout);

        Title = "Vyx";
        Icon = BitmapFrame.Create(assembly.GetManifestResourceStream("logo"), BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
        Content = root;
        Width = 760;
        Height = 420;
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.CanMinimize;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = root is Panel ? ((Panel) root).Background : null;
        // Its own title bar, with the shadow and the rounded corners of Windows.
        WindowChrome.SetWindowChrome(this, new WindowChrome { CaptionHeight = 56, GlassFrameThickness = new Thickness(0, 0, 0, 1), ResizeBorderThickness = new Thickness(0), UseAeroCaptionButtons = false });
        SourceInitialized += (s, e) =>
        {
            int round = 2; // DWMWCP_ROUND, ignored before Windows 11
            DwmSetWindowAttribute(new WindowInteropHelper(this).Handle, 33, ref round, sizeof(int));
        };

        heading = (TextBlock) root.FindName("Heading");
        message = (TextBlock) root.FindName("Message");
        note = (TextBlock) root.FindName("Note");
        percent = (TextBlock) root.FindName("Percent");
        option = (CheckBox) root.FindName("Option");
        main = (Button) root.FindName("Main");
        second = (Button) root.FindName("Second");
        quit = (Button) root.FindName("Quit");
        words = (FrameworkElement) root.FindName("Words");
        buttons = (FrameworkElement) root.FindName("Buttons");
        lit = (Canvas) root.FindName("Lit");
        parts = new[] { "PartTop", "PartLeft", "PartRight" }.Select(name => (System.Windows.Shapes.Path) root.FindName(name)).ToArray();
        ((TextBlock) root.FindName("Version")).Text = version == null ? "Vyx" : "Vyx " + version;

        Button minimize = (Button) root.FindName("Minimize");
        foreach (Button button in new[] { minimize, quit }) WindowChrome.SetIsHitTestVisibleInChrome(button, true);
        minimize.Click += (s, e) => WindowState = WindowState.Minimized;
        quit.Click += (s, e) => Close();
        main.Click += (s, e) => onMain();
        second.Click += (s, e) => onSecond();
        Closing += (s, e) => e.Cancel = busy;
        KeyDown += (s, e) => { if (e.Key == System.Windows.Input.Key.Escape) Close(); };
        Loaded += (s, e) => Assemble();

        if (uninstall) ShowUninstall(Close);
        else ShowInstall();
    }

    private static Brush Frozen(byte red, byte green, byte blue)
    {
        Brush brush = new SolidColorBrush(Color.FromRgb(red, green, blue));
        brush.Freeze();
        return brush;
    }

    private void ShowInstall()
    {
        uninstalling = false;
        List<string> found = Setup.Found, without = Setup.Without;
        SetValue(LevelProperty, found.Count > 0 ? 100.0 : 0.0);
        if (found.Count == 0)
        {
            Screen("Discord n'est pas là", "Vyx s'ajoute à l'application Discord, et elle n'est pas installée sur ce PC. Installe-la, puis reviens ici.", null, null);
            Choices("Télécharger Discord", false, () => Process.Start("https://discord.com/download"), "Réessayer", ShowInstall);
            return;
        }

        string phoenix = Setup.HasPhoenix ? "Retirer l'ancienne application xCord Phoenix" : null;
        if (!Setup.Installed)
        {
            Screen("Installer Vyx", "Vyx s'ajoute à ton Discord. Ton compte, tes serveurs et tes messages ne changent pas.", WillClose(found, "l'installation"), phoenix);
            Choices("Installer", false, Run, null, null);
        }
        else
        {
            string current = Setup.InstalledVersion;
            bool same = current != null && current == version;
            if (same && without.Count > 0)
            {
                Screen("Ajouter Vyx", "Vyx n'est pas encore dans " + List(without) + ". Tes réglages sont gardés.", WillClose(found, "l'installation"), phoenix);
                Choices("Ajouter", false, Run, "Désinstaller", () => ShowUninstall(ShowInstall));
                option.IsChecked = phoenix != null;
                return;
            }
            Screen(same ? "Vyx est déjà là" : "Mettre à jour Vyx",
                same ? "Tu as déjà la " + version + ". Réinstalle-la si quelque chose ne marche plus. Tes réglages sont gardés."
                    : (current == null || version == null ? "Vyx est déjà dans ton Discord." : "Tu passes de la " + current + " à la " + version + ".") + " Tes réglages sont gardés.",
                WillClose(found, same ? "l'installation" : "la mise à jour"), phoenix);
            Choices(same ? "Réinstaller" : "Mettre à jour", false, Run, "Désinstaller", () => ShowUninstall(ShowInstall));
        }
        option.IsChecked = phoenix != null;
    }

    /// <summary>"Discord, Discord PTB et Discord Canary".</summary>
    private static string List(List<string> names)
    {
        return names.Count < 2 ? string.Concat(names) : string.Join(", ", names.Take(names.Count - 1)) + " et " + names.Last();
    }

    private static string WillClose(List<string> names, string during)
    {
        return names.Count == 0 ? null : List(names) + (names.Count == 1 ? " se fermera" : " se fermeront") + " pendant " + during + ".";
    }

    private void ShowUninstall(Action back)
    {
        uninstalling = true;
        Screen("Désinstaller Vyx", "Ton Discord redevient comme avant. Ton compte n'est pas touché.", WillClose(Setup.Found, "la désinstallation"), "Supprimer aussi mes réglages Vyx");
        option.IsChecked = false;
        Choices("Désinstaller", true, Run, "Garder Vyx", back);
    }

    private void Screen(string title, string text, string small, string choice)
    {
        heading.Text = title;
        message.Text = text;
        note.Text = small;
        note.Visibility = small == null ? Visibility.Collapsed : Visibility.Visible;
        option.Content = choice;
        option.Visibility = choice == null ? Visibility.Collapsed : Visibility.Visible;
        percent.Visibility = busy ? Visibility.Visible : Visibility.Collapsed;
        buttons.Visibility = busy ? Visibility.Collapsed : Visibility.Visible;
        quit.IsEnabled = !busy;
        if (!Animated) return;
        words.BeginAnimation(OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(180)));
    }

    private void Choices(string first, bool danger, Action onFirst, string other, Action onOther)
    {
        main.Content = first;
        main.Background = danger ? Red : White;
        main.Foreground = danger ? Brushes.White : Black;
        main.BorderBrush = Brushes.Black;
        onMain = onFirst;
        second.Content = other;
        second.Visibility = other == null ? Visibility.Collapsed : Visibility.Visible;
        onSecond = onOther;
        main.Focus();
    }

    private void Run()
    {
        bool chosen = option.IsChecked == true;
        busy = true;
        Screen(uninstalling ? "Désinstallation" : Setup.Installed ? "Mise à jour" : "Installation", "", null, null);
        MoveTo(0, 200, null);

        Thread worker = new Thread(() =>
        {
            Exception error = null;
            Action<string, int> report = (text, value) => Dispatcher.BeginInvoke((Action) (() =>
            {
                message.Text = text;
                MoveTo(value, 450, null);
            }));
            try
            {
                if (uninstalling) Setup.Uninstall(chosen, report);
                else Setup.Install(chosen, report);
            }
            catch (Exception ex) { error = ex; }
            Dispatcher.BeginInvoke((Action) (() =>
            {
                if (error != null) ShowError(error);
                else MoveTo(100, 800, () => ShowDone(chosen));
            }));
        });
        worker.IsBackground = true;
        worker.SetApartmentState(ApartmentState.STA); // for the shortcuts
        worker.Start();
    }

    private void ShowError(Exception error)
    {
        busy = false;
        MoveTo(0, 300, null);
        Screen("Ça n'a pas marché", error is IOException || error is UnauthorizedAccessException
            ? "Un fichier de Discord est encore utilisé. Quitte Discord (clic droit sur son icône près de l'horloge), puis réessaie."
            : error.Message, null, null);
        Choices("Réessayer", false, Run, "Fermer", Close);
    }

    private void ShowDone(bool everything)
    {
        busy = false;
        if (uninstalling)
            Screen("Vyx est parti", "Ton Discord est redevenu comme avant." + (everything ? "" : " Tes réglages Vyx sont gardés, au cas où tu reviens."), null, null);
        else
            Screen("C'est prêt", "Vyx est dans ton Discord. Tu trouveras ses réglages dans les paramètres.", "Pour l'enlever un jour : Paramètres de Windows, puis Applications.", null);
        Choices(Setup.OpenLabel, false, () => { Setup.OpenDiscord(); Close(); }, "Fermer", Close);
        if (!uninstalling) Assemble();
    }

    /// <summary>The progress, from 0 to 100. The logo empties when Vyx leaves.</summary>
    private void MoveTo(double progress, int milliseconds, Action then)
    {
        DoubleAnimation move = new DoubleAnimation(uninstalling ? 100 - progress : progress, TimeSpan.FromMilliseconds(Animated ? milliseconds : 1))
        {
            EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut }
        };
        if (then != null) move.Completed += (s, e) => then();
        BeginAnimation(LevelProperty, move);
    }

    private void ShowLevel(double level)
    {
        // The mark goes from 15 to 85 in its box of 100.
        double height = 70 * level / 100;
        lit.Clip = level >= 100 ? null : new RectangleGeometry(new Rect(0, 85 - height, 100, height));
        percent.Text = Math.Round(uninstalling ? 100 - level : level) + " %";
    }

    /// <summary>The three parts of the logo slide into place.</summary>
    private void Assemble()
    {
        if (!Animated) return;
        Vector[] from = { new Vector(0, -9), new Vector(-9, 7), new Vector(9, 7) };
        for (int i = 0; i < parts.Length; i++)
        {
            TimeSpan wait = TimeSpan.FromMilliseconds(70 * i), time = TimeSpan.FromMilliseconds(520);
            IEasingFunction ease = new QuinticEase { EasingMode = EasingMode.EaseOut };
            TranslateTransform place = (TranslateTransform) parts[i].RenderTransform;
            place.X = from[i].X;
            place.Y = from[i].Y;
            place.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(from[i].X, 0, time) { BeginTime = wait, EasingFunction = ease });
            place.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(from[i].Y, 0, time) { BeginTime = wait, EasingFunction = ease });
        }
    }
}

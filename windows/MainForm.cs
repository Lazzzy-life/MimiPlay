using System;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MimiPlay;

internal sealed class MainForm : Form
{
    private const string VirtualHost = "app.mimiplay.local";
    private const string StartUrl = "https://" + VirtualHost + "/index.html";
    private const int DarkTitleBarAttribute = 20;

    private readonly WebView2 _webView = new();
    private readonly string _wwwDirectory;
    private readonly string _dataRoot;

    internal static string ResolveDataRoot()
    {
        var custom = Environment.GetEnvironmentVariable("MIMIPLAY_DATA_DIR");
        if (!string.IsNullOrWhiteSpace(custom)) return custom;
        // Portable by default: keep the WebView2 profile next to MimiPlay.exe.
        return Path.Combine(AppContext.BaseDirectory, "MimiPlayData");
    }

    internal static void LogStartup(string message)
    {
        var line = $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {message}{Environment.NewLine}";
        foreach (var folder in new[] { ResolveDataRoot(), AppContext.BaseDirectory })
        {
            try
            {
                Directory.CreateDirectory(folder);
                File.AppendAllText(Path.Combine(folder, "startup.log"), line);
            }
            catch
            {
                // Logging must never stop the player from starting.
            }
        }
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int attributeValue, int size);

    public MainForm()
    {
        LogStartup("MainForm constructor enter");
        Text = "MimiPlay · ASMR 助眠音频播放器";
        Width = 1360;
        Height = 860;
        MinimumSize = new Size(940, 620);
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(10, 6, 20);
        try
        {
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        }
        catch
        {
            // The embedded application icon is still used by Explorer and the taskbar.
        }

        _wwwDirectory = Path.Combine(AppContext.BaseDirectory, "www");
        _dataRoot = ResolveDataRoot();
        _webView.Dock = DockStyle.Fill;
        _webView.DefaultBackgroundColor = Color.FromArgb(10, 6, 20);
        Controls.Add(_webView);

        Load += async (_, _) => await InitializeAsync();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        try
        {
            var enabled = 1;
            DwmSetWindowAttribute(Handle, DarkTitleBarAttribute, ref enabled, sizeof(int));
        }
        catch
        {
            // Older Windows versions keep their normal title bar.
        }
    }

    private async Task InitializeAsync()
    {
        if (!Directory.Exists(_wwwDirectory))
        {
            LogStartup("www directory missing: " + _wwwDirectory);
            MessageBox.Show(
                "找不到应用资源目录：\n" + _wwwDirectory + "\n\n请重新解压完整的 MimiPlay 压缩包，并保持 MimiPlay.exe 与 www 文件夹在一起。",
                "MimiPlay", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }

        try
        {
            Directory.CreateDirectory(_dataRoot);
            LogStartup("starting; www=" + _wwwDirectory + "; data=" + _dataRoot);
            var version = CoreWebView2Environment.GetAvailableBrowserVersionString();
            LogStartup("WebView2 runtime: " + version);
            var userData = Path.Combine(_dataRoot, "WebView2");
            var environment = await CoreWebView2Environment.CreateAsync(null, userData);
            await _webView.EnsureCoreWebView2Async(environment);

            var core = _webView.CoreWebView2;
            core.NavigationCompleted += (_, args) =>
                LogStartup("navigation completed: success=" + args.IsSuccess + "; error=" + args.WebErrorStatus);
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = true;
            core.Settings.IsSwipeNavigationEnabled = false;
            core.NewWindowRequested += (_, args) => args.Handled = true;
            core.SetVirtualHostNameToFolderMapping(VirtualHost, _wwwDirectory, CoreWebView2HostResourceAccessKind.Allow);
            LogStartup("navigating to " + StartUrl);
            core.Navigate(StartUrl);
        }
        catch (WebView2RuntimeNotFoundException ex)
        {
            LogStartup("WebView2 runtime missing: " + ex.Message);
            MessageBox.Show(
                "未检测到 Microsoft Edge WebView2 运行时。\n\nWindows 11 已自带；Windows 10 可从微软官网安装“WebView2 Runtime”后再打开 MimiPlay。",
                "MimiPlay", MessageBoxButtons.OK, MessageBoxIcon.Information);
            Close();
        }
        catch (Exception ex)
        {
            LogStartup("startup failed: " + ex);
            MessageBox.Show("MimiPlay 启动失败：\n" + ex.Message, "MimiPlay", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        try
        {
            _webView.Dispose();
        }
        catch
        {
            // Ignore shutdown errors.
        }
        base.OnFormClosing(e);
    }
}

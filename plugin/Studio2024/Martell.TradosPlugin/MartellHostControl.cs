using System;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using Sdl.Desktop.IntegrationApi.Interfaces;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// Hosts the Fidelis UI (the built web app in the plugin's ui\ folder) in WebView2.
    /// The UI talks to Trados only through <see cref="HostBridge"/>: QA reads only; writes happen
    /// only for actions the user starts (segment edits, saving, batch tasks, reports).
    /// With sidebarOnly it shows just the sidebar (the copy in the navigation pane): that page
    /// gets its state from the Fidelis view in the browser, not from Trados, so it has no bridge.
    /// </summary>
    public sealed class MartellHostControl : UserControl, IUIControl
    {
        private const string HostName = "martell.local";
        /// <summary>The origin of the Fidelis page; the bridge answers only this origin.</summary>
        internal const string AppOrigin = "https://" + HostName;
        private static readonly Color Background = Color.FromArgb(0x13, 0x15, 0x18);

        private WebView2 _webView;
        private readonly Label _status;
        private readonly bool _sidebarOnly;
        private HostBridge _bridge;
        private bool _started;

        public MartellHostControl(bool sidebarOnly = false)
        {
            _sidebarOnly = sidebarOnly;
            BackColor = Background;
            Dock = DockStyle.Fill;
            _status = new Label
            {
                Dock = DockStyle.Fill,
                TextAlign = ContentAlignment.MiddleCenter,
                ForeColor = Color.FromArgb(0xB8, 0xBE, 0xC7),
                BackColor = Background,
                Font = new Font("Segoe UI", 10f),
                Text = "Loading Fidelis…",
            };
            _webView = NewWebView();
            Controls.Add(_webView);
            Controls.Add(_status);
        }

        private static WebView2 NewWebView() => new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Background, Visible = false };

        /// <summary>A WebView2 control whose start was interrupted cannot be started again: it is replaced by a new one.</summary>
        private void ReplaceWebView()
        {
            _bridge?.Dispose();
            _bridge = null;
            WebView2 old = _webView;
            _webView = NewWebView();
            Controls.Remove(old);
            old.Dispose();
            Controls.Add(_webView);
            Controls.SetChildIndex(_webView, 0);
        }

        /// <summary>
        /// The port of MARTELL_DEVTOOLS_PORT (1024-65535), or null. Set when Trados starts (npm run trados:debug), it lets
        /// tools/martell-mcp drive the Fidelis views over the DevTools protocol on 127.0.0.1; unset, nothing changes.
        /// </summary>
        internal static int? DevToolsPort(string value) =>
            int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out int port) && port >= 1024 && port <= 65535 ? port : (int?)null;

        /// <summary>Folder the plugin was unpacked to by Trados Studio.</summary>
        public static string PluginDirectory => Path.GetDirectoryName(typeof(MartellHostControl).Assembly.Location);

        protected override async void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            if (_started || DesignMode)
            {
                return;
            }
            _started = true;
            string view = _sidebarOnly ? " (sidebar)" : string.Empty;
            for (int attempt = 1; ; attempt++)
            {
                try
                {
                    await StartAsync();
                    return;
                }
                catch (Exception ex) when (attempt < WebViewStart.Attempts && WebViewStart.Interrupted(ex) && !IsDisposed)
                {
                    // Trados froze or replaced this window while WebView2 started (it does while it waits for an
                    // unreachable license server); the browser closed the view. A new WebView2 control starts normally.
                    MartellLog.Warning("startup", "WebView2 stopped while the Fidelis view started; starting it again" + view, ex, new { attempt });
                    ReplaceWebView();
                    await Task.Delay(TimeSpan.FromSeconds(attempt));
                    if (IsDisposed)
                    {
                        return;
                    }
                }
                catch (Exception ex)
                {
                    ShowError(ex, MartellLog.Fatal("startup", "The Fidelis view could not start" + view, ex));
                    return;
                }
            }
        }

        private async Task StartAsync()
        {
            string uiFolder = Path.Combine(PluginDirectory, "ui");
            string indexFile = Path.Combine(uiFolder, "index.html");
            if (!File.Exists(indexFile))
            {
                throw new FileNotFoundException("The Fidelis UI files are missing from the plugin folder.", indexFile);
            }

            string dataFolder = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Martell.TradosPlugin", "WebView2");
            MartellLog.Info("startup", "Starting WebView2 " + CoreWebView2Environment.GetAvailableBrowserVersionString() + (_sidebarOnly ? " (sidebar)" : string.Empty));
            // Testing only: both views share the data folder, so they get the same options (WebView2 requires it).
            int? devToolsPort = DevToolsPort(Environment.GetEnvironmentVariable("MARTELL_DEVTOOLS_PORT"));
            CoreWebView2EnvironmentOptions options = devToolsPort.HasValue ? new CoreWebView2EnvironmentOptions("--remote-debugging-port=" + devToolsPort.Value) : null;
            if (devToolsPort.HasValue && !_sidebarOnly)
            {
                MartellLog.Warning("startup", "DevTools protocol open on 127.0.0.1:" + devToolsPort.Value + " for testing (MARTELL_DEVTOOLS_PORT). Close Trados to end it.");
            }
            CoreWebView2Environment environment = await CoreWebView2Environment.CreateAsync(null, dataFolder, options);
            await _webView.EnsureCoreWebView2Async(environment);

            CoreWebView2 core = _webView.CoreWebView2;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false; // F5, Ctrl+F etc. reach Fidelis instead of the browser
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
#if DEBUG
            core.Settings.AreDevToolsEnabled = true;
#else
            core.Settings.AreDevToolsEnabled = devToolsPort.HasValue;
#endif
            await ClearCacheAfterUpdateAsync(core, indexFile, dataFolder);

            core.SetVirtualHostNameToFolderMapping(HostName, uiFolder, CoreWebView2HostResourceAccessKind.Deny);
            core.NewWindowRequested += OnNewWindowRequested;
            core.NavigationStarting += OnNavigationStarting;
            core.NavigationCompleted += OnNavigationCompleted;
            if (_sidebarOnly)
            {
                core.Navigate("https://" + HostName + "/index.html?pane=sidebar");
                return;
            }
            _bridge = new HostBridge(core, this);
            core.Navigate("https://" + HostName + "/index.html");
        }

        /// <summary>Plugin updates replace the UI files; drop cached copies so the new version loads.</summary>
        private static async Task ClearCacheAfterUpdateAsync(CoreWebView2 core, string indexFile, string dataFolder)
        {
            var index = new FileInfo(indexFile);
            string stamp = index.LastWriteTimeUtc.Ticks.ToString(CultureInfo.InvariantCulture) + ":" + index.Length.ToString(CultureInfo.InvariantCulture);
            string stampFile = Path.Combine(dataFolder, "ui-version.txt");
            if (File.Exists(stampFile) && File.ReadAllText(stampFile) == stamp)
            {
                return;
            }
            await core.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache);
            Directory.CreateDirectory(dataFolder);
            File.WriteAllText(stampFile, stamp);
        }

        private void OnNavigationStarting(object sender, CoreWebView2NavigationStartingEventArgs e)
        {
            string uri = e.Uri ?? string.Empty;
            if (uri.StartsWith("https://" + HostName + "/", StringComparison.OrdinalIgnoreCase)
                || uri.StartsWith("blob:", StringComparison.OrdinalIgnoreCase)
                || uri.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }
            // Never navigate the Fidelis view away from the app; open web links in the browser.
            e.Cancel = true;
            OpenExternal(uri);
        }

        private void OnNewWindowRequested(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            e.Handled = true;
            OpenExternal(e.Uri);
        }

        private void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (e.IsSuccess)
            {
                _webView.Visible = true;
                _status.Visible = false;
            }
            else
            {
                var error = new InvalidOperationException("The Fidelis UI could not be loaded (" + e.WebErrorStatus + ").");
                ShowError(error, MartellLog.Error("startup", error.Message, null, new { status = e.WebErrorStatus.ToString(), sidebar = _sidebarOnly }));
            }
        }

        internal static void OpenExternal(string uri)
        {
            if (Uri.TryCreate(uri, UriKind.Absolute, out Uri parsed)
                && (parsed.Scheme == Uri.UriSchemeHttps || parsed.Scheme == Uri.UriSchemeHttp))
            {
                Process.Start(new ProcessStartInfo(parsed.AbsoluteUri) { UseShellExecute = true });
            }
        }

        private void ShowError(Exception ex, string reference)
        {
            _webView.Visible = false;
            _status.Visible = true;
            string hint = ex is WebView2RuntimeNotFoundException
                ? Environment.NewLine + Environment.NewLine + "Install the Microsoft Edge WebView2 Runtime and restart Trados Studio."
                : string.Empty;
            _status.Text = "Fidelis could not start." + Environment.NewLine + Environment.NewLine + ex.Message + hint
                + Environment.NewLine + Environment.NewLine + "Error reference: " + reference + Environment.NewLine + "Log folder: " + MartellLog.Folder;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                _bridge?.Dispose();
                _webView.Dispose();
                _status.Dispose();
            }
            base.Dispose(disposing);
        }
    }
}

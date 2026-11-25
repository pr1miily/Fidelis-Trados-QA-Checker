using System;
using Sdl.Desktop.IntegrationApi;
using Sdl.Desktop.IntegrationApi.Extensions;
using Sdl.Desktop.IntegrationApi.Interfaces;
using Sdl.TranslationStudioAutomation.IntegrationApi.Presentation.DefaultLocations;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// The "Fidelis" view in the Trados Studio navigation pane. It hosts the Fidelis UI
    /// (the same app as the standalone build) in a WebView2 control. The navigation pane above
    /// the view list shows a copy of Fidelis's sidebar.
    /// </summary>
    [View(
        Id = "Martell_QaView",
        Name = "Martell_View_Name",
        Description = "Martell_View_Description",
        Icon = "Martell_Icon",
        LocationByType = typeof(TranslationStudioDefaultViews.TradosStudioViewsLocation),
        AllowViewParts = false)]
    public class MartellViewController : AbstractViewController
    {
        private readonly Lazy<MartellHostControl> _content = new Lazy<MartellHostControl>(() => new MartellHostControl());
        private readonly Lazy<MartellHostControl> _sidebar = new Lazy<MartellHostControl>(() => new MartellHostControl(sidebarOnly: true));

        protected override void Initialize(IViewContext context)
        {
            MartellLog.InstallCrashHandlers();
            MartellLog.Info("startup", "Fidelis view initialized · plugin " + typeof(MartellViewController).Assembly.GetName().Version);
        }

        protected override IUIControl GetContentControl()
        {
            return _content.Value;
        }

        protected override IUIControl GetExplorerBarControl()
        {
            return _sidebar.Value;
        }

        public override void Dispose(bool disposing)
        {
            MartellLog.Info("shutdown", "Fidelis view closed");
            if (disposing && _content.IsValueCreated)
            {
                _content.Value.Dispose();
            }
            if (disposing && _sidebar.IsValueCreated)
            {
                _sidebar.Value.Dispose();
            }
            base.Dispose(disposing);
            MartellLog.Flush();
        }
    }
}

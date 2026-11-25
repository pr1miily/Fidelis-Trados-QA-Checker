using Sdl.Desktop.IntegrationApi;
using Sdl.Desktop.IntegrationApi.Extensions;
using Sdl.TranslationStudioAutomation.IntegrationApi;
using Sdl.TranslationStudioAutomation.IntegrationApi.Presentation.DefaultLocations;

namespace Martell.TradosPlugin
{
    /// <summary>"Quality Assurance" group on the Home ribbon tab (PluginResources: Martell_RibbonGroup_Name).</summary>
    [RibbonGroup("Martell_RibbonGroup", "Martell_RibbonGroup_Name")]
    [RibbonGroupLayout(LocationByType = typeof(TranslationStudioDefaultRibbonTabs.HomeRibbonTabLocation))]
    public class MartellRibbonGroup : AbstractRibbonGroup
    {
    }

    /// <summary>Ribbon button that opens the Fidelis view.</summary>
    [Action("Martell_OpenQaView", "Martell_Action_Name", "Martell_Action_Description", Icon = "Martell_Icon")]
    [ActionLayout(typeof(MartellRibbonGroup), 10, DisplayType.Large, "", false)]
    public class OpenMartellQaViewAction : AbstractAction
    {
        protected override void Execute()
        {
            SdlTradosStudio.Application.GetController<MartellViewController>().Activate();
        }
    }
}

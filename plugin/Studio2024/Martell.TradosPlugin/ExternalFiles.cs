using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using Sdl.Core.Globalization;
using Sdl.Core.Settings;
using Sdl.FileTypeSupport.Framework.Core.Utilities.IntegrationApi;
using Sdl.FileTypeSupport.Framework.IntegrationApi;
using Sdl.FileTypeSupport.Framework.NativeApi;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// External files for QA (files that are not in the project): a Bilingual Excel workbook converted to SDLXLIFF by
    /// Trados' own Bilingual Excel file type (File Type Support Framework), with the file type settings of the project
    /// that lends its configuration: its source and translation columns, embedded content and the like. The workbook
    /// is copied to a folder of its own in %TEMP%, converted there, and the folder is deleted: the user's file and the
    /// project are not touched. Worker thread.
    /// </summary>
    internal static class ExternalFiles
    {
        internal static IFileTypeDefinition BilingualExcel(IFileTypeManager manager) =>
            manager.FileTypeDefinitions.FirstOrDefault(d => (d.FileTypeInformation?.FileTypeDefinitionId.Id ?? string.Empty).IndexOf("Bilingual Excel", StringComparison.OrdinalIgnoreCase) >= 0);

        /// <summary>
        /// The workbook as SDLXLIFF text, with the file type Trados used and its messages. settings: the project's
        /// settings bundle (null: Trados' default settings, as the tests use).
        /// </summary>
        public static Dictionary<string, object> ConvertWorkbook(byte[] workbook, ISettingsBundle settings, string sourceLanguage, string targetLanguage)
        {
            // An .xlsx is a ZIP package: anything else is refused before Trados sees it.
            if (workbook == null || workbook.Length < 4 || workbook[0] != (byte)'P' || workbook[1] != (byte)'K')
            {
                throw new InvalidOperationException("Not an Excel workbook (.xlsx).");
            }
            IFileTypeManager manager = DefaultFileTypeManager.CreateInstance(true);
            if (settings != null)
            {
                manager.SettingsBundle = settings;
            }
            IFileTypeDefinition definition = BilingualExcel(manager) ?? throw new InvalidOperationException("Trados has no Bilingual Excel file type on this computer.");
            string id = definition.FileTypeInformation.FileTypeDefinitionId.Id;
            string folder = Path.Combine(Path.GetTempPath(), "fidelis-external-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(folder);
            try
            {
                string input = Path.Combine(folder, "workbook.xlsx"), output = Path.Combine(folder, "workbook.xlsx.sdlxliff");
                File.WriteAllBytes(input, workbook);
                var messages = new List<string>();
                IMultiFileConverter converter = manager.GetConverterToDefaultBilingual(id, input, output, new CultureInfo(sourceLanguage), new Codepage(), (sender, e) =>
                {
                    if (e.Level >= ErrorLevel.Warning && !string.IsNullOrWhiteSpace(e.Message))
                    {
                        messages.Add(e.Message.Trim());
                    }
                });
                converter.SynchronizeDocumentProperties();
                converter.DocumentInfo.SourceLanguage = new Language(sourceLanguage);
                converter.DocumentInfo.TargetLanguage = new Language(targetLanguage);
                converter.Parse();
                if (!File.Exists(output))
                {
                    throw new InvalidOperationException("Trados' Bilingual Excel file type made no bilingual file" + (messages.Count > 0 ? ": " + string.Join(" ", messages) : "."));
                }
                return new Dictionary<string, object> { ["sdlxliff"] = File.ReadAllText(output), ["fileType"] = id, ["messages"] = messages };
            }
            finally
            {
                try
                {
                    Directory.Delete(folder, true);
                }
                catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                {
                    // Removed with the next clean-up of %TEMP%.
                }
            }
        }
    }
}

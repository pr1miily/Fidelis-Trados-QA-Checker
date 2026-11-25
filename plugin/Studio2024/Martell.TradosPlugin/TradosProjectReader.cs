using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using Sdl.Core.Globalization;
using Sdl.ProjectAutomation.Core;
using Sdl.ProjectAutomation.FileBased;

namespace Martell.TradosPlugin
{
    /// <summary>Editor state of project files, collected from EditorController by the bridge.</summary>
    internal sealed class OpenDocumentState
    {
        public Guid[] FileIds { get; set; } = new Guid[0];
        public bool IsDirty { get; set; }
    }

    /// <summary>
    /// Describes a Trados project for the Fidelis UI using the Project Automation API
    /// (Trados Studio 2024): project info, languages, project files with their local paths,
    /// and the configured translation memories, MT providers and termbases.
    ///
    /// READ-ONLY: only Get* members are used. Resources are classified from their
    /// configuration; local files are checked for existence only and server resources
    /// (GroupShare, cloud) are not contacted here. Termbases are opened by the QA termbase
    /// check when it runs (TradosTerminology).
    /// </summary>
    internal static class TradosProjectReader
    {
        /// <summary>
        /// One entry of the project list: project info only (no file lists), so listing every
        /// project stays cheap. A project whose info cannot be read is listed with the error.
        /// </summary>
        public static Dictionary<string, object> Summarize(FileBasedProject project, FileBasedProject current)
        {
            string path = project?.FilePath;
            try
            {
                ProjectInfo info = project.GetProjectInfo();
                return new Dictionary<string, object>
                {
                    ["id"] = info.Id.ToString(),
                    ["name"] = info.Name,
                    ["projectFilePath"] = path,
                    ["folder"] = info.LocalProjectFolder,
                    ["sourceLanguage"] = Iso(info.SourceLanguage),
                    ["targetLanguages"] = (info.TargetLanguages ?? new Language[0]).Select(Iso).ToArray(),
                    ["createdAt"] = Iso8601(info.CreatedAt),
                    ["dueDate"] = info.DueDate.HasValue ? Iso8601(info.DueDate.Value) : null,
                    ["status"] = info.Status.ToString(),
                    ["isCurrent"] = current != null && string.Equals(current.FilePath, path, StringComparison.OrdinalIgnoreCase),
                };
            }
            catch (Exception ex)
            {
                MartellLog.Error("projects", "Could not read the project " + Path.GetFileName(path ?? string.Empty), ex);
                return new Dictionary<string, object>
                {
                    ["name"] = Path.GetFileNameWithoutExtension(path ?? "Unknown project"),
                    ["projectFilePath"] = path,
                    ["error"] = ex.Message,
                };
            }
        }

        public static Dictionary<string, object> Describe(FileBasedProject project, IReadOnlyCollection<OpenDocumentState> openDocuments)
        {
            ProjectInfo info = project.GetProjectInfo();
            var open = new HashSet<Guid>((openDocuments ?? new OpenDocumentState[0]).SelectMany(d => d.FileIds));
            var dirty = new HashSet<Guid>((openDocuments ?? new OpenDocumentState[0]).Where(d => d.IsDirty).SelectMany(d => d.FileIds));

            var targetFiles = new List<object>();
            foreach (ProjectFile file in project.GetTargetLanguageFiles() ?? new ProjectFile[0])
            {
                targetFiles.Add(DescribeFile(file, open, dirty));
            }
            var sourceFiles = new List<object>();
            foreach (ProjectFile file in project.GetSourceLanguageFiles() ?? new ProjectFile[0])
            {
                sourceFiles.Add(DescribeFile(file, open, dirty));
            }

            return new Dictionary<string, object>
            {
                ["id"] = info.Id.ToString(),
                ["name"] = info.Name,
                ["description"] = info.Description,
                ["projectFilePath"] = project.FilePath,
                ["folder"] = info.LocalProjectFolder,
                ["sourceLanguage"] = Iso(info.SourceLanguage),
                ["targetLanguages"] = (info.TargetLanguages ?? new Language[0]).Select(Iso).ToArray(),
                ["createdAt"] = Iso8601(info.CreatedAt),
                ["createdBy"] = info.CreatedBy,
                ["dueDate"] = info.DueDate.HasValue ? Iso8601(info.DueDate.Value) : null,
                ["status"] = info.Status.ToString(),
                ["projectType"] = info.ProjectType.ToString(),
                ["isCompleted"] = info.IsCompleted,
                ["serverUri"] = info.ServerUri?.ToString(),
                ["organizationPath"] = info.OrganizationPath,
                ["files"] = targetFiles,
                ["sourceFiles"] = sourceFiles,
                ["resources"] = DescribeResources(project, info),
                ["openFiles"] = open.Count,
                ["unsavedFiles"] = dirty.Count,
            };
        }

        /// <summary>
        /// The bilingual file (.sdlxliff) of a project file. LocalFilePath is the latest file version:
        /// in finished projects that is the generated target file (e.g. the translated .xlsx), not the
        /// bilingual file to check. The bilingual file then sits next to it with Trados' naming (the
        /// source file's .sdlxliff name, or "&lt;native name&gt;.sdlxliff"). GetProjectFileVersionHistory
        /// is not used: in Studio 18.1.4 it throws for local file-based projects.
        /// </summary>
        internal static string BilingualPath(ProjectFile file)
        {
            string path = file.LocalFilePath;
            return path != null && path.EndsWith(".sdlxliff", StringComparison.OrdinalIgnoreCase) ? path : BilingualCandidate(file);
        }

        private static Dictionary<string, object> DescribeFile(ProjectFile file, HashSet<Guid> open, HashSet<Guid> dirty)
        {
            string path = file.LocalFilePath;
            string bilingualPath = BilingualPath(file);
            return new Dictionary<string, object>
            {
                ["id"] = file.Id.ToString(),
                ["name"] = file.Name,
                ["originalName"] = file.OriginalName,
                ["path"] = path,
                ["bilingualPath"] = bilingualPath,
                ["bilingualFileExists"] = bilingualPath != null && File.Exists(bilingualPath),
                ["nativePath"] = bilingualPath == path ? null : path,
                ["folder"] = file.Folder,
                ["language"] = Iso(file.Language),
                ["role"] = file.Role.ToString(),
                ["fileTypeId"] = file.FileTypeId,
                ["sizeBytes"] = file.Size,
                ["lastModified"] = Iso8601(file.LastModified),
                ["localFileState"] = file.LocalFileState.ToString(),
                ["sourceFileId"] = file.SourceFile?.Id.ToString(),
                ["openInEditor"] = open.Contains(file.Id),
                ["unsavedChanges"] = dirty.Contains(file.Id),
            };
        }

        // ------------------------------------------------------------- resources

        private static List<object> DescribeResources(FileBasedProject project, ProjectInfo info)
        {
            var resources = new List<object>();
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            void AddProviders(TranslationProviderConfiguration configuration, string scope)
            {
                if (configuration?.Entries == null)
                {
                    return;
                }
                foreach (TranslationProviderCascadeEntry entry in configuration.Entries)
                {
                    AddProvider(entry.MainTranslationProvider, scope, entry.PerformUpdate, false);
                    foreach (TranslationProviderReference projectTm in entry.ProjectTranslationMemories ?? new List<TranslationProviderReference>())
                    {
                        AddProvider(projectTm, scope, false, true);
                    }
                }
            }

            void AddProvider(TranslationProviderReference reference, string scope, bool updated, bool projectTm)
            {
                if (reference?.Uri == null || !seen.Add(scope + "|" + reference.Uri))
                {
                    return;
                }
                resources.Add(ClassifyProvider(reference, scope, updated, projectTm));
            }

            AddProviders(project.GetTranslationProviderConfiguration(), "All languages");
            foreach (Language target in info.TargetLanguages ?? new Language[0])
            {
                TranslationProviderConfiguration languageConfiguration = project.GetTranslationProviderConfiguration(target);
                if (languageConfiguration != null && languageConfiguration.OverrideParent)
                {
                    AddProviders(languageConfiguration, Iso(target));
                }
            }

            // obtainCopy: true, so nothing can change the project's own configuration object.
            TermbaseConfiguration termbases = project.GetTermbaseConfiguration(true);
            foreach (Termbase termbase in termbases?.Termbases ?? new List<Termbase>())
            {
                resources.Add(ClassifyTermbase(termbase, termbases.TermbaseServerUri));
            }
            return resources;
        }

        private const string TmSearch = "Searched through Trados, read-only, by the TM consistency check when it is on and by the Translation memory panel; nothing is written to it.";

        private static Dictionary<string, object> ClassifyProvider(TranslationProviderReference reference, string scope, bool updated, bool projectTm)
        {
            string uri = reference.Uri.OriginalString;
            string scheme = uri.Contains(":") ? uri.Substring(0, uri.IndexOf(':')).ToLowerInvariant() : uri.ToLowerInvariant();
            var result = new Dictionary<string, object>
            {
                ["uri"] = uri,
                ["scope"] = scope,
                ["enabled"] = reference.Enabled,
                ["state"] = reference.State,
                ["updatedByTrados"] = updated,
                ["usedByQa"] = false,
            };

            if (scheme == "sdltm.file")
            {
                string path = LocalPathFromTmUri(uri);
                bool exists = path != null && File.Exists(path);
                result["kind"] = "translationMemory";
                result["location"] = "local";
                result["name"] = path != null ? Path.GetFileNameWithoutExtension(path) : uri;
                result["path"] = path;
                result["availability"] = exists ? "found" : "missing";
                // Enabled TMs are searched, read-only, by the TM consistency check and the Translation memory panel (TradosTranslationMemory).
                result["usedByQa"] = reference.Enabled;
                result["note"] = (projectTm ? "Project translation memory. " : "File-based translation memory. ")
                    + (exists ? "The file exists on this computer. " : "The file was not found on this computer. ")
                    + TmSearch;
            }
            else if (scheme.StartsWith("sdltm.http", StringComparison.Ordinal))
            {
                result["kind"] = "translationMemory";
                result["location"] = "server";
                result["name"] = QueryValue(uri, "tmName") ?? uri;
                result["server"] = ServerPart(uri.Substring("sdltm.".Length));
                result["availability"] = "notChecked";
                result["usedByQa"] = reference.Enabled;
                result["note"] = "Server translation memory (GroupShare), opened with the login Trados has stored. " + TmSearch;
            }
            else if (scheme.Contains("languagecloud") || scheme.Contains("cloud"))
            {
                result["kind"] = "translationMemory";
                result["location"] = "cloud";
                result["name"] = uri;
                result["availability"] = "notChecked";
                result["note"] = "Cloud resource. Fidelis does not connect to it: only file-based and GroupShare translation memories are searched.";
            }
            else
            {
                string client = QueryValue(uri, "client_name");
                result["kind"] = "machineTranslation";
                result["location"] = "plugin";
                result["name"] = scheme + (client != null ? " (" + client + ")" : string.Empty);
                result["availability"] = "notChecked";
                result["note"] = "Translation provider plug-in (machine translation or another service). Not used by QA and not contacted by Fidelis.";
            }
            return result;
        }

        private static Dictionary<string, object> ClassifyTermbase(Termbase termbase, Uri serverUri)
        {
            var result = new Dictionary<string, object>
            {
                ["kind"] = "termbase",
                ["name"] = termbase.Name,
                ["enabled"] = termbase.Enabled,
                ["scope"] = "All languages",
                // Enabled termbases are searched by the QA termbase check (TradosTerminology).
                ["usedByQa"] = termbase.Enabled,
            };
            const string Search = "Searched by the QA termbase check when it is on; if Trados cannot open it, the run reports the check as not run.";
            if (termbase is LocalTermbase local)
            {
                bool exists = !string.IsNullOrEmpty(local.FilePath) && File.Exists(local.FilePath);
                result["location"] = "local";
                result["path"] = local.FilePath;
                result["availability"] = exists ? "found" : "missing";
                result["note"] = (exists ? "The termbase file exists on this computer. " : "The termbase file was not found on this computer. ") + Search;
            }
            else
            {
                result["location"] = "server";
                result["server"] = serverUri?.ToString();
                result["availability"] = "notChecked";
                result["note"] = "Server termbase (GroupShare), opened with the login Trados has stored. " + Search;
            }
            return result;
        }

        // --------------------------------------------------------------- helpers

        private static string BilingualCandidate(ProjectFile file)
        {
            if (string.IsNullOrEmpty(file.LocalFilePath))
            {
                return null;
            }
            string folder = Path.GetDirectoryName(file.LocalFilePath);
            var candidates = new List<string>();
            string sourcePath = file.SourceFile?.LocalFilePath;
            if (sourcePath != null && sourcePath.EndsWith(".sdlxliff", StringComparison.OrdinalIgnoreCase))
            {
                candidates.Add(Path.Combine(folder, Path.GetFileName(sourcePath)));
            }
            candidates.Add(file.LocalFilePath + ".sdlxliff");
            return candidates.FirstOrDefault(File.Exists) ?? candidates[0];
        }

        private static string LocalPathFromTmUri(string uri)
        {
            try
            {
                return new Uri(uri.Substring("sdltm.".Length)).LocalPath;
            }
            catch (UriFormatException)
            {
                return null;
            }
        }

        private static string QueryValue(string uri, string key)
        {
            int question = uri.IndexOf('?');
            if (question < 0)
            {
                return null;
            }
            foreach (string pair in uri.Substring(question + 1).Split('&'))
            {
                int equals = pair.IndexOf('=');
                if (equals > 0 && string.Equals(Uri.UnescapeDataString(pair.Substring(0, equals)), key, StringComparison.OrdinalIgnoreCase))
                {
                    return Uri.UnescapeDataString(pair.Substring(equals + 1).Replace('+', ' '));
                }
            }
            return null;
        }

        private static string ServerPart(string uri)
        {
            return Uri.TryCreate(uri, UriKind.Absolute, out Uri parsed) ? parsed.GetLeftPart(UriPartial.Authority) : null;
        }

        private static string Iso(Language language) => language?.IsoAbbreviation;

        /// <summary>ISO 8601 in UTC; times without a kind are local times in Trados.</summary>
        internal static string Iso8601(DateTime value) =>
            (value.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(value, DateTimeKind.Local) : value).ToUniversalTime().ToString("o", CultureInfo.InvariantCulture);
    }
}

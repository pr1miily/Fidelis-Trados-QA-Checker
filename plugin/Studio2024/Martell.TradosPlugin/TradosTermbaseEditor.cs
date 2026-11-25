using System;
using System.Drawing;
using System.Linq;
using System.Windows.Forms;
using Sdl.Core.Globalization;
using Sdl.Terminology.TerminologyProvider.Core;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// Trados' own termbase editor, the one of the Termbase Viewer in the Editor view (ITerminologyProviderViewerWinFormsUI,
    /// from TerminologyProviderManager), in a window of its own. It adds and edits entries of local and GroupShare
    /// termbases as the Trados Editor does: through Trados' termbase connection, with Trados' GroupShare login and the
    /// user's rights on the termbase. The user saves (or cancels) there; Fidelis then reads the termbase to check the
    /// result. UI thread.
    /// </summary>
    internal sealed class TradosTermbaseEditor : Form
    {
        private readonly Label _status = new Label { AutoSize = true, Padding = new Padding(0, 8, 12, 0) };
        private readonly ITerminologyProviderViewerWinFormsUI _viewer;

        /// <summary>The user saved at least once (Save, or Trados reported a change of the termbase).</summary>
        public bool Saved { get; private set; }

        /// <summary>The entry the editor showed last (its id once Trados saved a new one).</summary>
        public Entry Selected => Safe(() => _viewer.SelectedTerm);

        /// <summary>Trados' editor for the termbase, or null when Trados has none for it.</summary>
        internal static ITerminologyProviderViewerWinFormsUI ViewerFor(ITerminologyProvider provider) =>
            TerminologyProviderManager.Instance.GetTerminologyProviderViewerWinFormsUI(provider.Uri);

        /// <summary>Why Trados' editor cannot change the termbase (null: it can, as far as Trados says before editing).</summary>
        internal static string WhyNotEditable(ITerminologyProvider provider, bool server)
        {
            if (provider.IsReadOnly)
            {
                return server ? "Trados opens it read-only: your GroupShare rights on this termbase allow reading only" : "Trados opens it read-only";
            }
            return ViewerFor(provider) == null ? "Trados has no termbase editor for it" : null;
        }

        private TradosTermbaseEditor(ITerminologyProvider provider, ITerminologyProviderViewerWinFormsUI viewer, CultureCode source, CultureCode target, string title, Action<ITerminologyProviderViewerWinFormsUI> start)
        {
            _viewer = viewer;
            Text = title;
            Width = 1000;
            Height = 740;
            MinimumSize = new Size(640, 420);
            StartPosition = FormStartPosition.CenterParent;
            ShowInTaskbar = false;
            MinimizeBox = false;
            Font = SystemFonts.MessageBoxFont;
            viewer.Initialize(provider, source, target);
            Control control = viewer.Control ?? throw new InvalidOperationException("Trados' termbase editor has no window for this termbase.");
            control.Dock = DockStyle.Fill;
            var save = new Button { Text = "Save to termbase", AutoSize = true, Padding = new Padding(8, 2, 8, 2) };
            var close = new Button { Text = "Close", AutoSize = true, Padding = new Padding(8, 2, 8, 2), DialogResult = DialogResult.Cancel };
            var bar = new FlowLayoutPanel { Dock = DockStyle.Bottom, FlowDirection = FlowDirection.RightToLeft, AutoSize = true, Padding = new Padding(8) };
            bar.Controls.Add(close);
            bar.Controls.Add(save);
            bar.Controls.Add(_status);
            Controls.Add(control);
            Controls.Add(bar);
            CancelButton = close;
            viewer.TermChanged += (sender, e) => Saved = true;
            save.Click += (sender, e) =>
            {
                try
                {
                    viewer.SaveTerm();
                    Saved = true;
                    _status.Text = "Saved by Trados. Close to see it in Fidelis.";
                }
                catch (Exception ex)
                {
                    _status.Text = "Not saved: " + Message(ex);
                }
            };
            Shown += (sender, e) =>
            {
                try
                {
                    start(viewer);
                }
                catch (Exception ex)
                {
                    _status.Text = "Trados could not open the entry: " + Message(ex);
                }
            };
            FormClosing += (sender, e) =>
            {
                if (Safe(() => viewer.IsEditing) && MessageBox.Show(this, "The entry has changes that are not saved. Close without saving them?", Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes)
                {
                    e.Cancel = true;
                }
            };
            FormClosed += (sender, e) =>
            {
                try
                {
                    if (Safe(() => viewer.IsEditing))
                    {
                        viewer.CancelTerm();
                    }
                    viewer.Release();
                }
                catch (Exception ex)
                {
                    MartellLog.Warning("termbase", "Trados' termbase editor did not close cleanly", ex);
                }
            };
        }

        private static T Safe<T>(Func<T> read)
        {
            try
            {
                return read();
            }
            catch (Exception)
            {
                return default(T);
            }
        }

        /// <summary>Trados' error in words a user can act on (login, connection, rights).</summary>
        internal static string Message(Exception ex)
        {
            Exception inner = ex;
            while (inner.InnerException != null && string.IsNullOrWhiteSpace(inner.Message))
            {
                inner = inner.InnerException;
            }
            switch (ex)
            {
                case Sdl.Terminology.TerminologyProvider.Core.Exceptions.InvalidCredentialsException _:
                    return "Trados' GroupShare login for this termbase was refused. Sign in again in Trados (File > Setup > GroupShare Servers).";
                case Sdl.Terminology.TerminologyProvider.Core.Exceptions.ConnectionException _:
                    return "the termbase server cannot be reached (" + inner.Message + ").";
                case UnauthorizedAccessException _:
                    return "your rights on this termbase do not allow this change (" + inner.Message + ").";
                default:
                    return inner.Message;
            }
        }

        /// <summary>The culture of a termbase language index, by its name (as the termbase names it, e.g. "English").</summary>
        internal static CultureCode Culture(ITerminologyProvider provider, string languageName)
        {
            ILanguage language = provider.GetLanguages()?.FirstOrDefault(l => string.Equals(l.Name, languageName, StringComparison.OrdinalIgnoreCase))
                ?? throw new InvalidOperationException("The termbase has no language " + languageName + ".");
            return new CultureCode(language.Locale?.Name ?? throw new InvalidOperationException("Trados gives no locale for " + languageName + "."));
        }

        /// <summary>Opens Trados' editor modally and returns once the user closed it.</summary>
        internal static TradosTermbaseEditor Run(IWin32Window owner, ITerminologyProvider provider, CultureCode source, CultureCode target, string title, Action<ITerminologyProviderViewerWinFormsUI> start)
        {
            ITerminologyProviderViewerWinFormsUI viewer = ViewerFor(provider) ?? throw new InvalidOperationException("Trados has no termbase editor for this termbase.");
            var editor = new TradosTermbaseEditor(provider, viewer, source, target, title, start);
            editor.ShowDialog(owner);
            return editor;
        }
    }
}

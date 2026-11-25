using System;

namespace Martell.TradosPlugin
{
    /// <summary>When the start of a Fidelis view is tried again (MartellHostControl).</summary>
    internal static class WebViewStart
    {
        /// <summary>Starts tried before the view shows its error.</summary>
        internal const int Attempts = 3;

        // HRESULT_FROM_WIN32(ERROR_INVALID_STATE): the browser closed the view's controller.
        private const int InvalidState = unchecked((int)0x8007139F);
        // E_ABORT: the view's window was destroyed before the controller was created.
        private const int Aborted = unchecked((int)0x80004004);

        /// <summary>
        /// True when WebView2 stopped because Trados froze or replaced the view's window while it started (seen while
        /// Trados waits for an unreachable license server at start-up): a new WebView2 control then starts normally.
        /// </summary>
        internal static bool Interrupted(Exception ex)
        {
            for (Exception e = ex; e != null; e = e.InnerException)
            {
                if (e.HResult == InvalidState || e.HResult == Aborted)
                {
                    return true;
                }
            }
            return false;
        }
    }
}

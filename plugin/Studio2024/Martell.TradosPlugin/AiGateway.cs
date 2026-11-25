using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// Calls AI providers for the Fidelis page with the user's API key, which only this class holds:
    /// keys are encrypted per provider with Windows data protection (current user) and never sent
    /// back to the page. A request may only go to the provider's own HTTPS origins (for Azure and
    /// custom endpoints: the origin saved together with the key), and the authentication header is
    /// added here, so the page cannot send the key anywhere else. Requests have a time limit and can
    /// be cancelled by the page (QA run cancelled).
    /// </summary>
    internal static class AiGateway
    {
        // Settable for the tests.
        internal static string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Martell.TradosPlugin", "ai");
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("Martell AI provider key");
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private const int MaxResponseChars = 8 * 1024 * 1024;

        /// <summary>The official API origins of each provider (regions included).</summary>
        private static readonly Dictionary<string, string[]> Origins = new Dictionary<string, string[]>(StringComparer.OrdinalIgnoreCase)
        {
            ["openai"] = new[] { "https://api.openai.com" },
            ["anthropic"] = new[] { "https://api.anthropic.com" },
            ["google"] = new[] { "https://generativelanguage.googleapis.com" },
            ["xai"] = new[] { "https://api.x.ai", "https://us.api.x.ai" },
            ["deepseek"] = new[] { "https://api.deepseek.com" },
            ["moonshot"] = new[] { "https://api.moonshot.ai", "https://api.moonshot.cn" },
            ["qwen"] = new[] { "https://dashscope-intl.aliyuncs.com", "https://dashscope-us.aliyuncs.com", "https://cn-hongkong.dashscope.aliyuncs.com", "https://dashscope.aliyuncs.com" },
        };

        /// <summary>Alibaba Model Studio workspace domains: &lt;workspace&gt;.&lt;region&gt;.maas.aliyuncs.com.</summary>
        private static readonly Regex QwenWorkspace = new Regex(@"^https://[a-z0-9][a-z0-9-]{0,62}\.(cn-beijing|us-east-1|ap-southeast-1|ap-northeast-1|cn-hongkong)\.maas\.aliyuncs\.com$", RegexOptions.Compiled);

        private static readonly string[] EndpointProviders = { "azure-openai", "custom" };

        internal static IEnumerable<string> Providers => Origins.Keys.Concat(EndpointProviders);

        private const int DefaultTimeoutMs = 5 * 60 * 1000;

        /// <summary>Requests in progress, by the page's request id (aiCancel).</summary>
        private static readonly ConcurrentDictionary<string, CancellationTokenSource> Running = new ConcurrentDictionary<string, CancellationTokenSource>();

        /// <summary>Headers the page may set; credentials are added by the gateway only.</summary>
        private static readonly string[] AllowedHeaders = { "content-type", "anthropic-version", "anthropic-beta" };

        // Settable for the tests (a handler that answers without network).
        internal static Lazy<HttpClient> Http = new Lazy<HttpClient>(() =>
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            // Each request has its own time limit (the AI Settings value, or 60 s for sign-in calls).
            // No redirects: .NET Framework would resend the key headers (x-api-key, api-key...) to the new host,
            // which may be outside the provider's allowed origins. A 3xx answer is returned as an error instead.
            return new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = Timeout.InfiniteTimeSpan };
        });

        private sealed class StoredKey
        {
            public string Key { get; set; }
            public string Origin { get; set; }
        }

        private static string CheckProvider(string provider)
        {
            if (string.IsNullOrEmpty(provider) || !(Origins.ContainsKey(provider) || EndpointProviders.Contains(provider, StringComparer.OrdinalIgnoreCase)))
            {
                throw new ArgumentException("Unknown AI provider: " + provider);
            }
            return provider.ToLowerInvariant();
        }

        private static string KeyPath(string provider) => Path.Combine(Folder, CheckProvider(provider) + ".key");

        internal static bool HasKey(string provider) => File.Exists(KeyPath(provider));

        /// <summary>"sk-…9fA2": enough to recognise a key, never enough to use it.</summary>
        internal static string Hint(string key)
        {
            string trimmed = (key ?? string.Empty).Trim();
            int dash = trimmed.IndexOf('-', 0, Math.Min(trimmed.Length, 8));
            string prefix = dash > 0 ? trimmed.Substring(0, dash + 1) : string.Empty;
            return prefix + "…" + (trimmed.Length > 4 ? trimmed.Substring(trimmed.Length - 4) : string.Empty);
        }

        /// <summary>Where a request for this provider may go, for messages.</summary>
        internal static string AllowedOrigin(string provider, string storedOrigin)
        {
            return Origins.TryGetValue(provider, out string[] origins) ? string.Join(", ", origins) : storedOrigin;
        }

        /// <summary>The origin of an HTTPS URL (scheme://host[:port]), or null.</summary>
        internal static string OriginOf(string url)
        {
            return Uri.TryCreate(url, UriKind.Absolute, out Uri uri) && uri.Scheme == Uri.UriSchemeHttps ? uri.GetLeftPart(UriPartial.Authority) : null;
        }

        internal static bool IsAllowed(string provider, string url, string storedOrigin)
        {
            string origin = OriginOf(url);
            if (origin == null)
            {
                return false;
            }
            if (Origins.TryGetValue(provider, out string[] origins))
            {
                return origins.Contains(origin, StringComparer.OrdinalIgnoreCase) || (string.Equals(provider, "qwen", StringComparison.OrdinalIgnoreCase) && QwenWorkspace.IsMatch(origin.ToLowerInvariant()));
            }
            return storedOrigin != null && string.Equals(storedOrigin, origin, StringComparison.OrdinalIgnoreCase);
        }

        private static StoredKey Read(string provider)
        {
            string path = KeyPath(provider);
            if (!File.Exists(path))
            {
                return null;
            }
            byte[] plain = ProtectedData.Unprotect(File.ReadAllBytes(path), Entropy, DataProtectionScope.CurrentUser);
            return Json.Deserialize<StoredKey>(Encoding.UTF8.GetString(plain));
        }

        public static Dictionary<string, object> Status(string provider)
        {
            StoredKey stored = Read(provider);
            return new Dictionary<string, object> { ["stored"] = stored != null, ["hint"] = stored == null ? null : Hint(stored.Key), ["origin"] = stored?.Origin };
        }

        /// <summary>Stores (or with an empty key removes) the provider's key, bound to the endpoint origin for Azure and custom endpoints.</summary>
        public static Dictionary<string, object> Store(string provider, string key, string endpoint)
        {
            string path = KeyPath(provider);
            if (string.IsNullOrWhiteSpace(key))
            {
                if (File.Exists(path))
                {
                    File.Delete(path);
                }
                return Status(provider);
            }
            // Alibaba's terms allow Coding Plan keys in interactive coding tools only, not in applications.
            if (string.Equals(provider, "qwen", StringComparison.OrdinalIgnoreCase) && key.Trim().StartsWith("sk-sp-", StringComparison.OrdinalIgnoreCase))
            {
                throw new ArgumentException("This is an Alibaba Cloud Coding Plan key (sk-sp-…), which may only be used in interactive coding tools. Use a Model Studio API key.");
            }
            string origin = Origins.ContainsKey(provider) ? null : OriginOf(endpoint);
            if (!Origins.ContainsKey(provider) && origin == null)
            {
                throw new ArgumentException("A valid HTTPS endpoint URL is required for this provider before its key can be stored.");
            }
            Directory.CreateDirectory(Folder);
            byte[] plain = Encoding.UTF8.GetBytes(Json.Serialize(new StoredKey { Key = key.Trim(), Origin = origin }));
            File.WriteAllBytes(path, ProtectedData.Protect(plain, Entropy, DataProtectionScope.CurrentUser));
            return Status(provider);
        }

        /// <summary>
        /// Sends one HTTPS request to the provider with its stored key, or with auth "account" with the ChatGPT
        /// sign-in (ChatGptAccount); returns the status code and body.
        /// </summary>
        public static Dictionary<string, object> Send(string provider, string url, string method, string body, Dictionary<string, object> headers, string auth = null, int timeoutMs = 0, string requestId = null)
        {
            bool post = string.Equals(method, "POST", StringComparison.OrdinalIgnoreCase);
            KeyValuePair<string, string> credential;
            if (auth == "account")
            {
                // ChatGPT plan usage: only the routes OpenAI documents for it.
                if (CheckProvider(provider) != "openai" || url != ChatGptAccount.Resource + (post ? "/responses" : "/models"))
                {
                    throw new InvalidOperationException("Refused: a ChatGPT sign-in may only be used for GET /v1/models and POST /v1/responses.");
                }
                credential = new KeyValuePair<string, string>("Authorization", "Bearer " + ChatGptAccount.AccessToken());
            }
            else
            {
                StoredKey stored = Read(provider) ?? throw new InvalidOperationException("No API key is stored for this provider. Save one in AI Settings.");
                if (!IsAllowed(provider, url, stored.Origin))
                {
                    throw new InvalidOperationException("Refused: requests for this provider may only go to " + (AllowedOrigin(provider, stored.Origin) ?? "its endpoint") + ".");
                }
                credential = KeyHeader(provider, stored.Key);
            }
            using (var request = new HttpRequestMessage(post ? HttpMethod.Post : HttpMethod.Get, url))
            {
                return Send(provider, auth == "account" ? "account" : "apiKey", credential, request, body, headers, timeoutMs > 0 ? timeoutMs : DefaultTimeoutMs, requestId);
            }
        }

        /// <summary>Stops a request in progress (the QA run was cancelled); unknown or finished ids are ignored.</summary>
        public static void Cancel(string requestId)
        {
            if (requestId != null && Running.TryGetValue(requestId, out CancellationTokenSource cancel))
            {
                cancel.Cancel();
            }
        }

        private static KeyValuePair<string, string> KeyHeader(string provider, string key)
        {
            switch (CheckProvider(provider))
            {
                case "anthropic":
                    return new KeyValuePair<string, string>("x-api-key", key);
                case "google":
                    return new KeyValuePair<string, string>("x-goog-api-key", key);
                case "azure-openai":
                    return new KeyValuePair<string, string>("api-key", key);
                default:
                    return new KeyValuePair<string, string>("Authorization", "Bearer " + key);
            }
        }

        private static Dictionary<string, object> Send(string provider, string auth, KeyValuePair<string, string> credential, HttpRequestMessage request, string body, Dictionary<string, object> headers, int timeoutMs, string requestId)
        {
            string contentType = "application/json";
            foreach (KeyValuePair<string, object> header in headers ?? new Dictionary<string, object>())
            {
                string name = header.Key.ToLowerInvariant();
                if (!AllowedHeaders.Contains(name) || !(header.Value is string value))
                {
                    continue;
                }
                if (name == "content-type")
                {
                    contentType = value;
                }
                else
                {
                    request.Headers.TryAddWithoutValidation(header.Key, value);
                }
            }
            request.Headers.TryAddWithoutValidation(credential.Key, credential.Value);
            if (request.Method == HttpMethod.Post)
            {
                request.Content = new StringContent(body ?? string.Empty, Encoding.UTF8, contentType);
            }
            var watch = System.Diagnostics.Stopwatch.StartNew();
            string host = request.RequestUri.Host;
            using (var userCancel = new CancellationTokenSource())
            using (var timeout = new CancellationTokenSource(timeoutMs))
            using (var linked = CancellationTokenSource.CreateLinkedTokenSource(userCancel.Token, timeout.Token))
            {
                if (requestId != null)
                {
                    Running[requestId] = userCancel;
                }
                try
                {
                    // The whole answer (streamed ones too) is read within the time limit.
                    using (HttpResponseMessage response = Http.Value.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, linked.Token).GetAwaiter().GetResult())
                    {
                        Task<string> read = response.Content.ReadAsStringAsync();
                        // Throws when the time is up or the run is cancelled; disposing the response stops the read.
                        Task.WaitAny(new Task[] { read }, linked.Token);
                        return Answer(provider, auth, host, watch, response, read.GetAwaiter().GetResult());
                    }
                }
                catch (OperationCanceledException ex)
                {
                    if (userCancel.IsCancellationRequested)
                    {
                        throw new OperationCanceledException("The AI request was cancelled.", ex);
                    }
                    throw new TimeoutException("The AI provider did not answer within " + (timeoutMs / 1000) + " s (" + host + ").", ex);
                }
                finally
                {
                    if (requestId != null)
                    {
                        Running.TryRemove(requestId, out _);
                    }
                }
            }
        }

        private static Dictionary<string, object> Answer(string provider, string auth, string host, System.Diagnostics.Stopwatch watch, HttpResponseMessage response, string text)
        {
            int status = (int)response.StatusCode;
            if (status >= 400)
            {
                // Status and timing only: provider replies may quote the request.
                MartellLog.Warning("ai", "AI provider replied HTTP " + status + (status == 429 ? " (rate limit or no credit)" : string.Empty), null,
                    new { provider, auth, host, status, elapsedMs = watch.ElapsedMilliseconds });
            }
            return new Dictionary<string, object>
            {
                ["status"] = status,
                ["body"] = text.Length > MaxResponseChars ? text.Substring(0, MaxResponseChars) : text,
            };
        }
    }
}

using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Martell.TradosPlugin
{
    /// <summary>
    /// "Sign in with ChatGPT" with ChatGPT plan usage, as OpenAI documents it for locally hosted apps
    /// (developers.openai.com/siwc/token-sharing-open-source): authorization code with PKCE in the system
    /// browser, a 127.0.0.1 loopback redirect, the ID token checked against OpenAI's published keys and the
    /// plan-usage scope checked before anything is stored. Tokens are kept encrypted with Windows data
    /// protection (current user), refreshed here and never sent to the page.
    /// </summary>
    internal static class ChatGptAccount
    {
        // Settable for the tests, which run the flow against a local server.
        internal static string Issuer = "https://auth.openai.com";
        internal static Action<string> OpenBrowser = url => Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        internal static TimeSpan SignInTimeout = TimeSpan.FromMinutes(5);

        internal const string Resource = "https://api.openai.com/v1";
        internal const string PlanScope = "chatgpt.tokens.use.direct";
        private const string Scopes = "openid profile email offline_access resource.invoke " + PlanScope;
        private const string RegistrationClient = "dynamic_agent_client";
        private const string CallbackPath = "/auth/callback";
        private const string AppName = "Fidelis";
        private static readonly string[] TerminalRefreshErrors = { "invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused" };
        private static readonly byte[] Entropy = Encoding.UTF8.GetBytes("Martell ChatGPT sign-in");
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        // Refresh tokens rotate: one refresh at a time, so two requests never spend the same token.
        private static readonly object Gate = new object();
        private static int _signingIn;
        // The sign-in waiting in the browser; cancelled from AI Settings (Cancel).
        private static CancellationTokenSource _waiting;

        private static string RecordPath => Path.Combine(AiGateway.Folder, "openai.account");
        private static string HostIdPath => Path.Combine(AiGateway.Folder, "chatgpt-host-id");

        internal sealed class Record
        {
            public string Email { get; set; }
            public string Subject { get; set; }
            public string ClientId { get; set; }
            /// <summary>The app name the client was registered with: OpenAI's sign-in page shows it. Null: before Fidelis kept it (registered as Martell QA).</summary>
            public string RegisteredAs { get; set; }
            public string IdToken { get; set; }
            public string AccessToken { get; set; }
            /// <summary>Null after a refresh was refused for good: signed in before, but expired.</summary>
            public string RefreshToken { get; set; }
            /// <summary>Unix seconds.</summary>
            public long ExpiresAt { get; set; }
            public string Scope { get; set; }
        }

        /// <summary>An OAuth error answer: its "error" code (null when the server sent none, e.g. HTTP 5xx).</summary>
        internal sealed class OAuthException : Exception
        {
            public OAuthException(string code, string message) : base(message)
            {
                Code = code;
            }

            public string Code { get; }
        }

        public static Dictionary<string, object> Status()
        {
            Record record = Read();
            // A record with only the issued client ID is a registration whose sign-in did not finish: not expired.
            bool expired = record?.IdToken != null && record.RefreshToken == null;
            return new Dictionary<string, object>
            {
                ["supported"] = true,
                ["connected"] = record?.IdToken != null && !expired,
                ["expired"] = expired,
                ["email"] = record?.Email,
                ["planUsage"] = record != null && HasScope(record.Scope, PlanScope),
            };
        }

        /// <summary>
        /// Opens OpenAI's sign-in page in the browser and waits (at most SignInTimeout) for its redirect. When OpenAI
        /// refuses the code (invalid_grant), the code is discarded and the sign-in runs once more with the issued client
        /// ID, as OpenAI documents (developers.openai.com/siwc/token-sharing-open-source/sign-in).
        /// </summary>
        public static Dictionary<string, object> Connect()
        {
            if (Interlocked.Exchange(ref _signingIn, 1) == 1)
            {
                throw new InvalidOperationException("A ChatGPT sign-in is already waiting in your browser (on a first sign-in Fidelis opens it a second time). Finish it there, or cancel it in AI Settings first.");
            }
            try
            {
                try
                {
                    return SignIn();
                }
                catch (OAuthException ex) when (ex.Code == "invalid_grant" && Read()?.ClientId != null)
                {
                    MartellLog.Info("ai", "ChatGPT sign-in: OpenAI refused the code (invalid_grant); signing in again with the issued client ID");
                    try
                    {
                        return SignIn();
                    }
                    catch (OAuthException again) when (again.Code == "invalid_grant")
                    {
                        throw new InvalidOperationException("OpenAI did not accept the ChatGPT sign-in (invalid_grant), also when Fidelis signed in again with its registration. Try Continue with ChatGPT once more; if it keeps failing, use an API key and send the error reference to support.", again);
                    }
                }
            }
            finally
            {
                _waiting = null;
                Interlocked.Exchange(ref _signingIn, 0);
            }
        }

        private static Dictionary<string, object> SignIn()
        {
            Record previous = Read();
            // A registration under another name (Martell QA, before the rename) is made again, so OpenAI's sign-in page
            // shows the app's name; the earlier sign-in is revoked once the new registration is approved.
            Record renamed = previous?.ClientId != null && previous.RegisteredAs != AppName ? previous : null;
            string clientId = renamed != null ? null : previous?.ClientId;
            string state = RandomToken(), nonce = RandomToken(), verifier = RandomToken();
            var listener = new TcpListener(IPAddress.Loopback, 0);
            listener.Start();
            try
            {
                string redirect = "http://127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port + CallbackPath;
                // Each stage is logged (never the URL, codes or tokens): a sign-in that stops can be traced.
                MartellLog.Info("ai", "ChatGPT sign-in: browser opened, waiting for OpenAI's answer", new { registration = clientId == null, timeoutMinutes = SignInTimeout.TotalMinutes });
                OpenBrowser(AuthorizeUrl(clientId, HostId(), redirect, state, nonce, Challenge(verifier), previous));
                Dictionary<string, string> callback;
                using (_waiting = new CancellationTokenSource())
                {
                    callback = WaitForCallback(listener, _waiting.Token);
                }
                _waiting = null;
                callback.TryGetValue("error", out string answerError);
                MartellLog.Info("ai", "ChatGPT sign-in: answer received from the browser", new { code = callback.ContainsKey("code"), error = answerError, issuedClient = callback.ContainsKey("client_id") });
                string issued = CheckCallback(callback, state, clientId);
                if (clientId == null)
                {
                    // The registration is kept before the code is exchanged: later sign-ins (and the retry after
                    // invalid_grant) reuse it instead of registering Fidelis again.
                    lock (Gate)
                    {
                        Save(new Record { ClientId = issued, RegisteredAs = AppName });
                    }
                    if (renamed?.RefreshToken != null)
                    {
                        Revoke(renamed);
                    }
                }
                Dictionary<string, object> tokens = PostForm(Issuer + "/api/accounts/oauth/token", new Dictionary<string, string>
                {
                    ["grant_type"] = "authorization_code",
                    ["client_id"] = issued,
                    ["code"] = callback["code"],
                    ["code_verifier"] = verifier,
                    ["redirect_uri"] = redirect,
                    ["resource"] = Resource,
                });
                MartellLog.Info("ai", "ChatGPT sign-in: tokens received, checking the ID token", new { scope = Text(tokens, "scope") });
                string idToken = Text(tokens, "id_token");
                Dictionary<string, object> claims = ValidateIdToken(idToken, issued, nonce, Keys());
                string subject = Text(claims, "sub");
                if (previous?.Subject != null && previous.ClientId == issued && previous.Subject != subject)
                {
                    throw new InvalidOperationException("Another ChatGPT account signed in. Disconnect the current account in AI Settings first.");
                }
                lock (Gate)
                {
                    Save(Update(new Record { ClientId = issued, RegisteredAs = AppName, Subject = subject, Email = Text(claims, "email"), IdToken = idToken }, tokens));
                }
                Dictionary<string, object> status = Status();
                MartellLog.Info("ai", "Signed in with ChatGPT", new { planUsage = status["planUsage"], registered = clientId == null });
                return status;
            }
            finally
            {
                listener.Stop();
            }
        }

        /// <summary>Stops a sign-in that is waiting for the browser (nothing happens when none is).</summary>
        public static void CancelSignIn()
        {
            try
            {
                _waiting?.Cancel();
            }
            catch (ObjectDisposedException)
            {
                // The sign-in finished in the meantime.
            }
        }

        /// <summary>A valid access token for ChatGPT plan usage, refreshed when it is about to expire.</summary>
        public static string AccessToken()
        {
            lock (Gate)
            {
                Record record = Read();
                // No record, or only a registration whose sign-in did not finish.
                if (record?.IdToken == null)
                {
                    throw new InvalidOperationException("No ChatGPT account is connected. Use Continue with ChatGPT in AI Settings, or switch to an API key.");
                }
                if (record.RefreshToken == null)
                {
                    throw new InvalidOperationException("The ChatGPT sign-in has expired or was revoked. Sign in again in AI Settings.");
                }
                if (!HasScope(record.Scope, PlanScope))
                {
                    throw new InvalidOperationException("ChatGPT plan usage was not allowed at sign-in. Sign in again and allow it, or switch to an API key.");
                }
                if (record.ExpiresAt > Now() + 120)
                {
                    return record.AccessToken;
                }
                Dictionary<string, object> tokens;
                try
                {
                    tokens = PostForm(Issuer + "/api/accounts/oauth/token", new Dictionary<string, string>
                    {
                        ["grant_type"] = "refresh_token",
                        ["client_id"] = record.ClientId,
                        ["refresh_token"] = record.RefreshToken,
                        ["resource"] = Resource,
                    });
                }
                catch (OAuthException ex) when (TerminalRefreshErrors.Contains(ex.Code))
                {
                    // The refresh token is unusable: the registration stays (to sign in again), the tokens go.
                    record.AccessToken = record.RefreshToken = null;
                    Save(record);
                    throw new InvalidOperationException("The ChatGPT sign-in has expired or was revoked. Sign in again in AI Settings.", ex);
                }
                Save(Update(record, tokens));
                return record.AccessToken;
            }
        }

        /// <summary>Revokes the sign-in at OpenAI (when it can) and deletes it here; "revoked" says whether OpenAI confirmed.</summary>
        public static Dictionary<string, object> Disconnect()
        {
            lock (Gate)
            {
                Record record = Read();
                // Without a usable refresh token there is nothing left to revoke.
                bool revoked = record?.RefreshToken == null || Revoke(record);
                if (File.Exists(RecordPath))
                {
                    File.Delete(RecordPath);
                }
                Dictionary<string, object> status = Status();
                status["revoked"] = revoked;
                return status;
            }
        }

        /// <summary>Revokes a sign-in's refresh token at OpenAI; false when it could not (it is removed from this computer anyway).</summary>
        private static bool Revoke(Record record)
        {
            try
            {
                string endpoint = Text(GetJson(Issuer + "/.well-known/openid-configuration"), "revocation_endpoint");
                // The refresh token goes to OpenAI's own sign-in server only.
                if (endpoint == null || !endpoint.StartsWith(Issuer + "/", StringComparison.Ordinal))
                {
                    endpoint = Issuer + "/api/accounts/oauth/revoke";
                }
                PostForm(endpoint, new Dictionary<string, string> { ["token"] = record.RefreshToken, ["token_type_hint"] = "refresh_token", ["client_id"] = record.ClientId });
                return true;
            }
            catch (Exception ex)
            {
                MartellLog.Warning("ai", "The ChatGPT sign-in could not be revoked at OpenAI; it was removed from this computer", ex);
                return false;
            }
        }

        // ------------------------------------------------------------------ protocol

        internal static string AuthorizeUrl(string clientId, string hostId, string redirect, string state, string nonce, string challenge, Record previous)
        {
            var query = new List<string>();
            void Add(string name, string value) => query.Add(name + "=" + Uri.EscapeDataString(value));
            Add("client_id", clientId ?? RegistrationClient);
            if (clientId == null)
            {
                Add("agent_name_hint", AppName);
            }
            Add("ext_agent_host_id", hostId);
            if (clientId != null && previous?.IdToken != null)
            {
                Add("id_token_hint", previous.IdToken);
                if (!string.IsNullOrEmpty(previous.Email))
                {
                    Add("login_hint", previous.Email);
                }
            }
            Add("response_type", "code");
            Add("redirect_uri", redirect);
            Add("scope", Scopes);
            Add("resource", Resource);
            Add("state", state);
            Add("nonce", nonce);
            Add("code_challenge_method", "S256");
            Add("code_challenge", challenge);
            return Issuer + "/api/accounts/authorize?" + string.Join("&", query);
        }

        /// <summary>The client ID to exchange the code with: issued on registration, the saved one on later sign-ins.</summary>
        internal static string CheckCallback(Dictionary<string, string> callback, string state, string clientId)
        {
            if (!callback.TryGetValue("state", out string returned) || returned != state)
            {
                throw new InvalidOperationException("The sign-in answer did not belong to this sign-in and was ignored. Try again.");
            }
            if (callback.TryGetValue("error", out string error))
            {
                callback.TryGetValue("error_description", out string description);
                throw new InvalidOperationException(error == "access_denied"
                    ? "The ChatGPT sign-in was cancelled in the browser."
                    : "ChatGPT refused the sign-in (" + error + (string.IsNullOrWhiteSpace(description) ? string.Empty : ": " + description) + ").");
            }
            if (!callback.TryGetValue("code", out string code) || string.IsNullOrEmpty(code))
            {
                throw new InvalidOperationException("ChatGPT sent no authorization code. Try again.");
            }
            callback.TryGetValue("client_id", out string issued);
            if (clientId == null)
            {
                if (string.IsNullOrEmpty(issued) || issued == RegistrationClient)
                {
                    throw new InvalidOperationException("ChatGPT did not complete the registration of Fidelis. Try again.");
                }
                return issued;
            }
            if (!string.IsNullOrEmpty(issued) && issued != clientId)
            {
                throw new InvalidOperationException("The sign-in answer was for another app registration and was ignored.");
            }
            return clientId;
        }

        /// <summary>Checks an RS256 ID token: signature (OpenAI's keys), issuer, audience, expiry and nonce. Returns its claims.</summary>
        internal static Dictionary<string, object> ValidateIdToken(string jwt, string clientId, string nonce, IEnumerable<Dictionary<string, object>> keys)
        {
            string[] parts = (jwt ?? string.Empty).Split('.');
            if (parts.Length != 3)
            {
                throw InvalidToken("it is not a signed token");
            }
            var header = Json.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(FromBase64Url(parts[0])));
            var claims = Json.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(FromBase64Url(parts[1])));
            if (Text(header, "alg") != "RS256")
            {
                throw InvalidToken("unexpected signature algorithm");
            }
            string kid = Text(header, "kid");
            Dictionary<string, object> key = keys.FirstOrDefault(k => Text(k, "kty") == "RSA" && (kid == null || Text(k, "kid") == kid)) ?? throw InvalidToken("signed with an unknown key");
            using (var rsa = new RSACng())
            {
                rsa.ImportParameters(new RSAParameters { Modulus = FromBase64Url(Text(key, "n")), Exponent = FromBase64Url(Text(key, "e")) });
                if (!rsa.VerifyData(Encoding.ASCII.GetBytes(parts[0] + "." + parts[1]), FromBase64Url(parts[2]), HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1))
                {
                    throw InvalidToken("the signature is not valid");
                }
            }
            claims.TryGetValue("aud", out object audience);
            bool forUs = audience is string single ? single == clientId : audience is IEnumerable list && list.Cast<object>().Any(a => a as string == clientId);
            if (Text(claims, "iss") != Issuer || !forUs)
            {
                throw InvalidToken("it was issued by or for someone else");
            }
            if (!claims.TryGetValue("exp", out object exp) || Convert.ToInt64(exp) < Now() - 60)
            {
                throw InvalidToken("it has expired");
            }
            if (Text(claims, "nonce") != nonce || string.IsNullOrEmpty(Text(claims, "sub")))
            {
                throw InvalidToken("it does not belong to this sign-in");
            }
            return claims;
        }

        internal static string Challenge(string verifier)
        {
            using (SHA256 sha = SHA256.Create())
            {
                return ToBase64Url(sha.ComputeHash(Encoding.ASCII.GetBytes(verifier)));
            }
        }

        internal static bool HasScope(string scope, string wanted) => (scope ?? string.Empty).Split(' ').Contains(wanted);

        private static Exception InvalidToken(string why) => new InvalidOperationException("The ChatGPT sign-in was refused because its ID token could not be verified: " + why + ".");

        private static Record Update(Record record, Dictionary<string, object> tokens)
        {
            record.AccessToken = Text(tokens, "access_token") ?? throw new InvalidOperationException("ChatGPT sent no access token.");
            // Rotated on every refresh; kept if a reply ever leaves it out.
            record.RefreshToken = Text(tokens, "refresh_token") ?? record.RefreshToken;
            record.Scope = Text(tokens, "scope") ?? record.Scope;
            record.ExpiresAt = Now() + (tokens.TryGetValue("expires_in", out object seconds) ? Convert.ToInt64(seconds) : 3600);
            return record;
        }

        private static IEnumerable<Dictionary<string, object>> Keys()
        {
            string jwksUri = Text(GetJson(Issuer + "/.well-known/openid-configuration"), "jwks_uri");
            if (jwksUri == null || !jwksUri.StartsWith(Issuer + "/", StringComparison.Ordinal))
            {
                jwksUri = Issuer + "/.well-known/jwks.json";
            }
            return GetJson(jwksUri).TryGetValue("keys", out object keys) && keys is IEnumerable list ? list.OfType<Dictionary<string, object>>().ToList() : new List<Dictionary<string, object>>();
        }

        // ------------------------------------------------------------------ loopback redirect

        private static Dictionary<string, string> WaitForCallback(TcpListener listener, CancellationToken cancel)
        {
            DateTime deadline = DateTime.UtcNow + SignInTimeout;
            while (true)
            {
                Task<TcpClient> accept = listener.AcceptTcpClientAsync();
                TimeSpan left = deadline - DateTime.UtcNow;
                bool answered;
                try
                {
                    answered = left > TimeSpan.Zero && accept.Wait((int)Math.Ceiling(left.TotalMilliseconds), cancel);
                }
                catch (OperationCanceledException)
                {
                    throw new OperationCanceledException("The ChatGPT sign-in was cancelled.");
                }
                if (!answered)
                {
                    throw new TimeoutException("The ChatGPT sign-in was not finished within " + SignInTimeout.TotalMinutes + " minutes. If the browser showed an error, sign in again and note it; if it showed nothing, check that the browser could open http://127.0.0.1 (no proxy for local addresses).");
                }
                using (TcpClient client = accept.Result)
                using (NetworkStream stream = client.GetStream())
                {
                    stream.ReadTimeout = 10000;
                    string target = ReadRequestTarget(stream);
                    int question = target?.IndexOf('?') ?? -1;
                    bool isCallback = target != null && (question < 0 ? target : target.Substring(0, question)) == CallbackPath;
                    // Browsers also ask for /favicon.ico and the like: answered, then the wait goes on.
                    Respond(stream, isCallback ? "200 OK" : "404 Not Found", isCallback ? "Fidelis received the ChatGPT sign-in. You can close this tab and go back to Trados Studio." : "Not found.");
                    if (isCallback)
                    {
                        return ParseQuery(question < 0 ? string.Empty : target.Substring(question + 1));
                    }
                }
            }
        }

        /// <summary>The path and query of the first request line; the headers are read to the end so the reply is not cut off.</summary>
        private static string ReadRequestTarget(Stream stream)
        {
            var head = new StringBuilder();
            var buffer = new byte[4096];
            while (head.Length < 32 * 1024 && head.ToString().IndexOf("\r\n\r\n", StringComparison.Ordinal) < 0)
            {
                int read = stream.Read(buffer, 0, buffer.Length);
                if (read <= 0)
                {
                    break;
                }
                head.Append(Encoding.ASCII.GetString(buffer, 0, read));
            }
            string[] requestLine = head.ToString().Split(new[] { "\r\n" }, StringSplitOptions.None)[0].Split(' ');
            return requestLine.Length >= 2 && requestLine[0] == "GET" ? requestLine[1] : null;
        }

        private static void Respond(Stream stream, string status, string message)
        {
            byte[] body = Encoding.UTF8.GetBytes("<!doctype html><meta charset=\"utf-8\"><title>Fidelis</title><body style=\"font:15px Segoe UI,sans-serif;margin:48px\"><p>" + WebUtility.HtmlEncode(message) + "</p></body>");
            byte[] head = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + body.Length + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
            stream.Write(head, 0, head.Length);
            stream.Write(body, 0, body.Length);
        }

        internal static Dictionary<string, string> ParseQuery(string query)
        {
            var values = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (string pair in query.Split(new[] { '&' }, StringSplitOptions.RemoveEmptyEntries))
            {
                int equals = pair.IndexOf('=');
                string name = Uri.UnescapeDataString((equals < 0 ? pair : pair.Substring(0, equals)).Replace('+', ' '));
                values[name] = equals < 0 ? string.Empty : Uri.UnescapeDataString(pair.Substring(equals + 1).Replace('+', ' '));
            }
            return values;
        }

        // ------------------------------------------------------------------ HTTP, storage

        /// <summary>One call to the sign-in server, stopped after 60 s.</summary>
        private static HttpResponseMessage Send(Func<CancellationToken, Task<HttpResponseMessage>> request)
        {
            using (var limit = new CancellationTokenSource(TimeSpan.FromSeconds(60)))
            {
                try
                {
                    return request(limit.Token).GetAwaiter().GetResult();
                }
                catch (OperationCanceledException)
                {
                    throw new OAuthException(null, "OpenAI's sign-in server did not answer within 60 s.");
                }
            }
        }

        private static Dictionary<string, object> GetJson(string url)
        {
            using (HttpResponseMessage response = Send(token => AiGateway.Http.Value.GetAsync(url, token)))
            {
                string text = response.Content.ReadAsStringAsync().GetAwaiter().GetResult();
                if (!response.IsSuccessStatusCode)
                {
                    throw new OAuthException(null, "OpenAI's sign-in server answered HTTP " + (int)response.StatusCode + ".");
                }
                return Json.Deserialize<Dictionary<string, object>>(text);
            }
        }

        private static Dictionary<string, object> PostForm(string url, Dictionary<string, string> fields)
        {
            using (var content = new FormUrlEncodedContent(fields))
            using (HttpResponseMessage response = Send(token => AiGateway.Http.Value.PostAsync(url, content, token)))
            {
                string text = response.Content.ReadAsStringAsync().GetAwaiter().GetResult();
                Dictionary<string, object> json = null;
                try
                {
                    json = string.IsNullOrWhiteSpace(text) ? new Dictionary<string, object>() : Json.Deserialize<Dictionary<string, object>>(text);
                }
                catch (ArgumentException)
                {
                    // Not JSON (a proxy or error page): reported by status below.
                }
                if (!response.IsSuccessStatusCode || json == null)
                {
                    string code = json == null ? null : Text(json, "error");
                    string description = json == null ? null : Text(json, "error_description");
                    // Error codes and descriptions only: OAuth error answers carry no tokens.
                    throw new OAuthException(code, "ChatGPT sign-in failed: " + (description ?? code ?? "HTTP " + (int)response.StatusCode) + ".");
                }
                return json;
            }
        }

        private static string HostId()
        {
            // Opaque and stable per computer, as the flow asks; not a credential and not user-identifying.
            if (File.Exists(HostIdPath))
            {
                string saved = File.ReadAllText(HostIdPath).Trim();
                if (saved.StartsWith("urn:uuid:", StringComparison.Ordinal))
                {
                    return saved;
                }
            }
            string id = "urn:uuid:" + Guid.NewGuid().ToString("D");
            Directory.CreateDirectory(AiGateway.Folder);
            File.WriteAllText(HostIdPath, id);
            return id;
        }

        private static Record Read()
        {
            if (!File.Exists(RecordPath))
            {
                return null;
            }
            byte[] plain = ProtectedData.Unprotect(File.ReadAllBytes(RecordPath), Entropy, DataProtectionScope.CurrentUser);
            return Json.Deserialize<Record>(Encoding.UTF8.GetString(plain));
        }

        internal static void Save(Record record)
        {
            Directory.CreateDirectory(AiGateway.Folder);
            string temp = RecordPath + ".tmp";
            File.WriteAllBytes(temp, ProtectedData.Protect(Encoding.UTF8.GetBytes(Json.Serialize(record)), Entropy, DataProtectionScope.CurrentUser));
            if (File.Exists(RecordPath))
            {
                File.Replace(temp, RecordPath, null);
            }
            else
            {
                File.Move(temp, RecordPath);
            }
        }

        private static string Text(Dictionary<string, object> values, string name) => values != null && values.TryGetValue(name, out object value) ? value as string : null;

        private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeSeconds();

        private static string RandomToken()
        {
            var bytes = new byte[32];
            using (var random = RandomNumberGenerator.Create())
            {
                random.GetBytes(bytes);
            }
            return ToBase64Url(bytes);
        }

        internal static string ToBase64Url(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');

        internal static byte[] FromBase64Url(string text)
        {
            string base64 = (text ?? string.Empty).Replace('-', '+').Replace('_', '/');
            return Convert.FromBase64String(base64.PadRight(base64.Length + (4 - base64.Length % 4) % 4, '='));
        }
    }
}

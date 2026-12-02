import { clearInvitationFromUrl, readPendingInvitation, rememberInvitation } from "./lib/invitations";
import { getSupabase } from "./lib/supabase";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import Dashboard from "./pages/Dashboard";
import WelcomeScreen from "./components/WelcomeScreen";
import { useSearchParams } from "react-router";
import { AuthLayout, PublicInfoPage } from "./components/PublicSite";
import "./App.css";

/**
 * Displays the dashboard when signed in, or the account form when signed out.
 * Keeps the selected view and entered form values in React state.
 *
 * @returns The account screen's JSX.
 */
function App() {
  // Capture signup confirmation before Supabase consumes the URL fragment.
  const welcomeIntent = useRef<"signup" | "signin" | null>(
    new URLSearchParams(window.location.hash.slice(1)).get("type") === "signup" ? "signup" : null
  );
  const [welcomeMode, setWelcomeMode] = useState<"signup" | "signin" | null>(null);
  const finishWelcome = useCallback(() => setWelcomeMode(null), []);
  const [pendingInvitation, setPendingInvitation] = useState(readPendingInvitation);
  const [search, setSearch] = useSearchParams();
  const page = search.get("page");
  const isSignUp = search.get("mode") === "signup";
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);

  /** Saves an incoming link in this tab while the recipient signs in. */
  useEffect(() => {
    function captureInvitation() {
      const token = readPendingInvitation();
      if (token) {
        rememberInvitation(token);
        setPendingInvitation(token);
        clearInvitationFromUrl();
      }
    }
    captureInvitation();
    window.addEventListener("hashchange", captureInvitation);
    return () => window.removeEventListener("hashchange", captureInvitation);
  }, []);

  function clearPendingInvitation() {
    rememberInvitation("");
    clearInvitationFromUrl();
    setPendingInvitation("");
  }

  /**
   * Keeps the screen in sync with Supabase's initial session and auth changes.
   * Returns cleanup that removes the listener when the component is removed.
   */
  useEffect(() => {
    try {
      const { data } = getSupabase().auth.onAuthStateChange(
        (_event, currentSession) => {
          if (currentSession && welcomeIntent.current) {
            setWelcomeMode(welcomeIntent.current);
            welcomeIntent.current = null;
          }
          if (!currentSession) setWelcomeMode(null);
          setSession(currentSession);
          setIsCheckingSession(false);
        }
      );

      return () => data.subscription.unsubscribe();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load your session."
      );
      setIsCheckingSession(false);
    }
  }, []);


  /**
   * Sends the form values to Supabase to create an account or sign in.
   * Updates loading, error, and success messages for the screen.
   *
   * @param event - The form submission event.
   * @returns A promise that finishes when the request is handled.
   */
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isLoading) return;

    setError("");
    setMessage("");
    setIsLoading(true);

    try {
      const supabase = getSupabase();

      if (isSignUp) {
        if (!fullName.trim()) {
          setError("Please enter your full name.");
          return;
        }

        welcomeIntent.current = "signup";
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
            },
          },
        });

        if (authError) throw authError;

        if (!data.session) welcomeIntent.current = null;
        setMessage(
          data.session
            ? "You are signed in!"
            : "Check your email for a confirmation link. If you already have an account, sign in."
        );
      } else {
        welcomeIntent.current = "signin";
        const { error: authError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (authError) throw authError;

        setMessage("You are signed in!");
      }

      setPassword("");
    } catch (err) {
      welcomeIntent.current = null;
      setError(
        err instanceof Error ? err.message : "Something went wrong. Try again."
      );
    } finally {
      setIsLoading(false);
    }
  }

  /**
   * Signs out the current browser session and clears the form.
   * The auth listener updates session state to show the sign-in view.
   *
   * @returns A promise that finishes when sign-out is handled.
   */
  async function handleSignOut() {
    if (isLoading) return;

    setIsLoading(true);
    setError("");
    setMessage("");

    try {
      const { error: authError } = await getSupabase().auth.signOut({
        scope: "local",
      });
      if (authError) throw authError;

      setFullName("");
      setEmail("");
      setPassword("");
      if (isSignUp) {
        setSearch(params => {
          params.delete("mode");
          return params;
        }, { replace: true });
      }
      setMessage("You have signed out.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to sign out. Try again."
      );
    } finally {
      setIsLoading(false);
    }
  }

  if (page === "about" || page === "developers" || page === "help") {
    return <PublicInfoPage page={page} signedIn={!!session} />;
  }

  if (!isCheckingSession && session) {
    return (
      <>
      <div inert={welcomeMode !== null} aria-hidden={welcomeMode !== null ? true : undefined}>
      <Dashboard
        key={session.user.id}
        pendingInvitation={pendingInvitation}
        onClearInvitation={clearPendingInvitation}
        userId={session.user.id}
        fullName={typeof session.user.user_metadata.full_name === "string" ? session.user.user_metadata.full_name : ""}
        accountCreatedAt={session.user.created_at}
        email={session.user.email ?? ""}
        onSignOut={handleSignOut}
        isSigningOut={isLoading}
        error={error}
      />
      </div>
      {welcomeMode && <WelcomeScreen
        mode={welcomeMode}
        fullName={typeof session.user.user_metadata.full_name === "string" ? session.user.user_metadata.full_name : ""}
        onComplete={finishWelcome}
      />}
      </>
    );
  }

  return (
    <AuthLayout>
        <div className="form-content">
          {isCheckingSession ? (
            <p role="status">Loading your account…</p>
          ) : (
            <>
              <h2>{isSignUp ? "Create an account" : "Sign in"}</h2>
              {pendingInvitation && <p role="status">You have a club invitation. Sign in or create an account with the invited email to continue.</p>}
              <form onSubmit={handleSubmit}>
                {isSignUp && (
                  <label>
                    Full name
                    <input
                      name="fullName"
                      placeholder="Your name"
                      autoComplete="name"
                      required
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                    />
                  </label>
                )}

                <label>
                  Email
                  <input
                    name="email"
                    type="email"
                    placeholder="you@example.org"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </label>

                <label>
                  Password
                  <input
                    key={isSignUp ? "new-password" : "current-password"}
                    name="password"
                    type="password"
                    placeholder="Enter your password"
                    autoComplete={isSignUp ? "new-password" : "current-password"}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </label>

                {error && <p role="alert">{error}</p>}
                {message && <p role="status">{message}</p>}

                <button
                  className="primary"
                  type="submit"
                  disabled={isLoading}
                >
                  {isLoading ? "Please wait…" : isSignUp ? "Create an account" : "Sign in"}
                </button>
              </form>

              <p className="auth-switch">
                {isSignUp ? "Already have an account?" : "New to C.E.O.?"}{" "}
                <button className="switch-button" type="button" disabled={isLoading} onClick={() => {
                  setError("");
                  setMessage("");
                  setSearch(params => {
                    if (isSignUp) params.delete("mode");
                    else params.set("mode", "signup");
                    return params;
                  });
                }}>
                  {isSignUp ? "Sign in" : "Create an account"}
                </button>
              </p>
            </>
          )}
        </div>
    </AuthLayout>
  );
}

export default App;

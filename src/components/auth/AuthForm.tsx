"use client";

import { publicAsset } from "@/lib/public-assets";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { signIn, signUp, resetPassword } from "@/app/actions/auth";
import { createClient } from "@/lib/supabase/client";
import { getAppOrigin } from "@/lib/urls";

type View = "login" | "signup" | "forgot";

type AuthFormProps = {
  initialView?: View;
  nextPath?: string;
  authError?: string;
  demoTrip?: boolean;
};
export function AuthForm(props: AuthFormProps) {
  return (
    <AuthFormSession
      key={JSON.stringify([
        props.initialView,
        props.nextPath,
        props.authError,
        props.demoTrip,
      ])}
      {...props}
    />
  );
}
function AuthFormSession({
  initialView = "login",
  nextPath = "/dashboard",
  authError,
  demoTrip = false,
}: AuthFormProps) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [fields, setFields] = useState({
    login: "",
    email: "",
    username: "",
    fullName: "",
    password: "",
  });
  const [view, setView] = useState<View>(initialView);
  const [showPassword, setShowPassword] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [oauthPending, setOauthPending] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(authError ? { type: "error", text: authError } : null);
  const router = useRouter();
  const destination = demoTrip ? "/dashboard/trips/import" : nextPath;
  const configured =
    !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const busy = isPending || oauthPending;
  const submitting = useRef(false);
  const changeView = (next: View) => {
    if (submitting.current) return;
    setView(next);
    setStatus(null);
    setShowPassword(false);
  };

  const handleSubmit = (formData: FormData) => {
    if (submitting.current) return;
    formData.set("next", destination);
    if (!configured) {
      setStatus({
        type: "error",
        text: "Sign-in is unavailable in this preview. Please try again when the app is connected.",
      });
      return;
    }
    submitting.current = true;
    setStatus(null);
    startTransition(async () => {
      try {
        const result =
          view === "login"
            ? await signIn(formData)
            : view === "signup"
              ? await signUp(formData)
              : await resetPassword(formData);
        if (!mounted.current) return;
        if (!result.success) {
          setStatus({
            type: "error",
            text: result.error || "Something went wrong. Please try again.",
          });
          return;
        }
        if (
          view === "forgot" ||
          ("checkEmail" in result && result.checkEmail)
        ) {
          setStatus({
            type: "success",
            text:
              view === "forgot"
                ? "Check your email for a password reset link."
                : "Check your email to confirm your account, then sign in.",
          });
        } else {
          router.push(destination);
          router.refresh();
        }
      } catch {
        if (!mounted.current) return;
        setStatus({
          type: "error",
          text: "We couldn’t complete your request. Please try again.",
        });
      } finally {
        submitting.current = false;
      }
    });
  };

  const handleGoogle = async () => {
    if (submitting.current) return;
    if (!configured) {
      setStatus({
        type: "error",
        text: "Google sign-in is unavailable in this preview.",
      });
      return;
    }
    submitting.current = true;
    setStatus(null);
    setOauthPending(true);
    try {
      const callback = new URL(
        "/auth/callback",
        getAppOrigin(window.location.origin),
      );
      callback.searchParams.set("next", destination);
      const { error } = await createClient().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callback.toString() },
      });
      if (!mounted.current) return;
      if (error) {
        setStatus({ type: "error", text: error.message });
        setOauthPending(false);
        submitting.current = false;
      }
    } catch {
      if (!mounted.current) return;
      setStatus({
        type: "error",
        text: "Google sign-in is unavailable. Please try again.",
      });
      setOauthPending(false);
      submitting.current = false;
    }
  };

  return (
    <main className="grid min-h-dvh bg-[#fafbf8] text-neutral-800 lg:grid-cols-[1fr_1.1fr]">
      <div className="relative h-40 overflow-hidden bg-neutral-900 sm:h-52 lg:h-auto lg:min-h-dvh">
        <Image
          src={publicAsset("/signinpicture.jpeg")}
          alt="Hiking adventure in the mountains"
          fill
          priority
          sizes="(min-width:1024px) 48vw, 100vw"
          className="object-cover"
        />
      </div>
      <div className="flex items-center justify-center px-6 py-8 sm:px-10 sm:py-12 lg:px-16">
        <div className="w-full max-w-sm">
          <div className="mb-7">
            <Link
              href={demoTrip ? "/try?view=trips&trip=custom" : "/try"}
              aria-label="GearPack demo"
              className="mb-9 inline-flex items-center gap-2.5 font-heading text-xl font-semibold tracking-tight"
            >
              <Image src="/logo-light.svg" alt="" width={28} height={28} />
              GearPack
            </Link>
            <h1 className="font-heading text-3xl font-medium tracking-tight">
              {view === "login"
                ? "Welcome back"
                : view === "signup"
                  ? "Create an account"
                  : "Reset your password"}
            </h1>
            <p className="mt-2 text-sm leading-6 text-neutral-500">
              {view === "login"
                ? "Your crew and gear, all here."
                : view === "signup"
                  ? "Open your closet. Plan with friends."
                  : "Enter your email and we’ll send you a reset link."}
            </p>
          </div>
          {status?.type === "success" ? (
            <div role="status" className="border-y border-neutral-200 py-6">
              <h3 className="font-heading text-xl font-semibold">
                Check your inbox.
              </h3>
              <p className="mt-2 text-sm leading-6 text-neutral-600">
                {status.text}
              </p>
              <button
                onClick={() => {
                  setFields((previous) => ({
                    ...previous,
                    login:
                      previous.email.trim() ||
                      previous.username.trim() ||
                      previous.login,
                  }));
                  changeView("login");
                }}
                className="primary-button mt-6"
              >
                Back to sign in
              </button>
            </div>
          ) : (
            <>
              {view !== "forgot" && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleGoogle}
                    className="secondary-button w-full rounded-lg py-3"
                  >
                    <svg
                      aria-hidden="true"
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                    >
                      <path
                        fill="#4285F4"
                        d="M21.6 12.2c0-.7-.1-1.4-.2-2.2H12v4.3h5.4a4.6 4.6 0 0 1-2 3v2.8h3.4c2-1.8 2.8-4.5 2.8-7.9Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 22c2.7 0 5-.9 6.8-2.5l-3.4-2.7c-.9.6-2 1-3.4 1-2.6 0-4.8-1.8-5.6-4.1H3v2.8A10 10 0 0 0 12 22Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M6.4 13.7a6 6 0 0 1 0-3.4V7.5H3a10 10 0 0 0 0 9l3.4-2.8Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 6.2c1.5 0 2.8.5 3.8 1.5L18.7 5A10 10 0 0 0 3 7.5l3.4 2.8C7.2 8 9.4 6.2 12 6.2Z"
                      />
                    </svg>
                    {oauthPending ? "Connecting…" : "Continue with Google"}
                  </button>
                  <div className="my-6 flex items-center gap-4 text-xs text-neutral-400">
                    <span className="h-px flex-1 bg-neutral-200" />
                    or with email
                    <span className="h-px flex-1 bg-neutral-200" />
                  </div>
                </>
              )}
              <form action={handleSubmit} className="space-y-4">
                <fieldset
                  disabled={busy}
                  className="space-y-5 disabled:opacity-60"
                >
                  {view === "signup" && (
                    <>
                      <label
                        className="block text-xs font-semibold"
                        htmlFor="fullName"
                      >
                        Full name
                        <input
                          id="fullName"
                          name="fullName"
                          value={fields.fullName}
                          onChange={(event) =>
                            setFields((previous) => ({
                              ...previous,
                              fullName: event.target.value,
                            }))
                          }
                          autoComplete="name"
                          required
                          maxLength={50}
                          className="field mt-2 h-12 rounded-lg"
                          placeholder="Alex Taylor"
                        />
                      </label>
                      <label
                        className="block text-xs font-semibold"
                        htmlFor="username"
                      >
                        Username
                        <input
                          id="username"
                          name="username"
                          value={fields.username}
                          onChange={(event) =>
                            setFields((previous) => ({
                              ...previous,
                              username: event.target.value,
                            }))
                          }
                          autoComplete="username"
                          required
                          minLength={3}
                          maxLength={25}
                          pattern="[a-zA-Z0-9_]+"
                          title="Use letters, numbers, or underscores"
                          className="field mt-2 h-12 rounded-lg"
                          placeholder="trailalex"
                        />
                      </label>
                    </>
                  )}
                  <label
                    className="block text-xs font-semibold"
                    htmlFor={view === "login" ? "login" : "email"}
                  >
                    {view === "login" ? "Email or username" : "Email address"}
                    <input
                      id={view === "login" ? "login" : "email"}
                      name={view === "login" ? "login" : "email"}
                      value={view === "login" ? fields.login : fields.email}
                      onChange={(event) =>
                        setFields((previous) => ({
                          ...previous,
                          [view === "login" ? "login" : "email"]:
                            event.target.value,
                        }))
                      }
                      type={view === "login" ? "text" : "email"}
                      autoComplete={view === "login" ? "username" : "email"}
                      required
                      className="field mt-2 h-12 rounded-lg"
                      placeholder="you@example.com"
                    />
                  </label>
                  {view !== "forgot" && (
                    <div>
                      <div className="flex items-center justify-between">
                        <label
                          className="text-xs font-semibold"
                          htmlFor="password"
                        >
                          Password
                        </label>
                        {view === "login" && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => changeView("forgot")}
                            className="text-xs font-medium text-emerald-800"
                          >
                            Forgot password?
                          </button>
                        )}
                      </div>
                      <div className="relative mt-2">
                        <input
                          id="password"
                          name="password"
                          value={fields.password}
                          onChange={(event) =>
                            setFields((previous) => ({
                              ...previous,
                              password: event.target.value,
                            }))
                          }
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={view === "signup" ? 8 : undefined}
                          autoComplete={
                            view === "signup"
                              ? "new-password"
                              : "current-password"
                          }
                          className="field h-12 rounded-lg pr-12"
                          placeholder={
                            view === "signup"
                              ? "At least 8 characters"
                              : "Your password"
                          }
                        />
                        <button
                          type="button"
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                          aria-pressed={showPassword}
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute inset-y-0 right-0 px-3 text-neutral-400"
                        >
                          {showPassword ? (
                            <EyeOff size={18} />
                          ) : (
                            <Eye size={18} />
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                  {status?.type === "error" && (
                    <p
                      role="alert"
                      className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                    >
                      {status.text}
                    </p>
                  )}
                  <button
                    type="submit"
                    className="primary-button w-full rounded-lg py-3.5"
                  >
                    {isPending ? (
                      <>
                        <LoaderCircle size={17} className="animate-spin" />
                        Working…
                      </>
                    ) : (
                      <>
                        {view === "login"
                          ? "Sign in"
                          : view === "signup"
                            ? "Create account"
                            : "Send reset link"}
                      </>
                    )}
                  </button>
                </fieldset>
              </form>
              <p className="mt-7 text-center text-sm text-neutral-500">
                {view === "login"
                  ? "Don’t have an account?"
                  : "Already have an account?"}{" "}
                <button
                  disabled={busy}
                  type="button"
                  onClick={() =>
                    changeView(view === "login" ? "signup" : "login")
                  }
                  className="ml-1 font-semibold text-emerald-800"
                >
                  {view === "login" ? "Create an account" : "Sign in"}
                </button>
              </p>
            </>
          )}
          <Link
            href={demoTrip ? "/try?view=trips&trip=custom" : "/try"}
            className="mt-6 block border-t border-neutral-200 pt-5 text-center text-sm font-medium text-[#36523b]"
          >
            {demoTrip ? "Back to your demo trip" : "Use without an account"}
          </Link>
          {!configured && (
            <p className="mt-5 text-center text-xs text-neutral-400">
              Sign-in is unavailable in this preview.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}

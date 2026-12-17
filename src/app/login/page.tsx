import { AuthForm } from "@/components/auth/AuthForm";
import { safeRedirectPath } from "@/lib/urls";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    next?: string;
    error?: string;
    demo?: string;
  }>;
}) {
  const params = await searchParams;
  return (
    <AuthForm
      initialView={params.view === "signup" ? "signup" : "login"}
      nextPath={safeRedirectPath(params.next)}
      demoTrip={
        params.demo === "trip" || params.next === "/dashboard/trips/import"
      }
      authError={
        params.error === "auth"
          ? "That sign-in link expired or could not be verified. Please try again."
          : undefined
      }
    />
  );
}

import { Welcome } from "@/components/guest/Welcome";
import { AuthForm } from "@/components/auth/AuthForm";
import { safeRedirectPath } from "@/lib/urls";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; next?: string; error?: string }>;
}) {
  const params = await searchParams;
  if (!params.view && !params.next && !params.error) return <Welcome />;
  return (
    <AuthForm
      initialView={params.view === "signup" ? "signup" : "login"}
      nextPath={safeRedirectPath(params.next)}
      authError={
        params.error === "auth"
          ? "That sign-in link expired or could not be verified. Please try again."
          : undefined
      }
    />
  );
}

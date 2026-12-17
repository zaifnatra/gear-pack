import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthForm } from "@/components/auth/AuthForm";

const mocks = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  signIn: vi.fn(),
  signUp: vi.fn(),
  reset: vi.fn(),
  oauth: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock("@/app/actions/auth", () => ({
  signIn: mocks.signIn,
  signUp: mocks.signUp,
  resetPassword: mocks.reset,
}));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ auth: { signInWithOAuth: mocks.oauth } }),
}));
vi.mock("next/image", () => ({
  default: ({ alt, src }: { alt: string; src: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={src} />
  ),
}));

describe("authentication controls", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test");
    mocks.signIn.mockResolvedValue({ success: true });
    mocks.signUp.mockResolvedValue({ success: true, checkEmail: true });
    mocks.reset.mockResolvedValue({ success: true });
    mocks.oauth.mockResolvedValue({
      error: { message: "Provider unavailable" },
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("shows and hides the password", async () => {
    render(<AuthForm />);
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "type",
      "password",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Show password" }),
    );
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
    await userEvent.click(
      screen.getByRole("button", { name: "Hide password" }),
    );
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "type",
      "password",
    );
  });

  it("keeps the login view while a sign-in request is pending", async () => {
    let finish!: (value: unknown) => void;
    mocks.signIn.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    render(<AuthForm />);
    await userEvent.type(screen.getByLabelText("Email or username"), "member");
    await userEvent.type(screen.getByLabelText("Password"), "password123");
    const forgot = screen.getByRole("button", { name: "Forgot password?" });
    act(() => {
      fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
      fireEvent.click(forgot);
    });
    expect(forgot).toBeDisabled();
    expect(screen.getByLabelText("Email or username")).toBeInTheDocument();
    await act(async () => finish({ success: false, error: "Try again" }));
    await userEvent.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(screen.getByRole("heading", { name: /Reset your password/ })).toBeInTheDocument();
  });
  it("signs in and navigates to the selected destination", async () => {
    render(<AuthForm nextPath="/dashboard/gear" />);
    await userEvent.type(
      screen.getByLabelText("Email or username"),
      "explorer",
    );
    await userEvent.type(screen.getByLabelText("Password"), "password123");
    await userEvent.click(screen.getByRole("button", { name: /^Sign in$/ }));
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith("/dashboard/gear"),
    );
    expect(mocks.signIn).toHaveBeenCalled();
  });
  it("opens signup directly from a demo trip and returns to that trip without signing in", () => {
    render(
      <AuthForm initialView="signup" demoTrip nextPath="/dashboard/trips" />,
    );
    expect(
      screen.getByRole("heading", { name: "Create an account" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Back to your demo trip" }),
    ).toHaveAttribute("href", "/try?view=trips&trip=custom");
  });
  it("returns a signed-in demo visitor to the import review instead of discarding their plan", async () => {
    render(<AuthForm demoTrip nextPath="/dashboard/trips" />);
    await userEvent.type(
      screen.getByLabelText("Email or username"),
      "explorer",
    );
    await userEvent.type(screen.getByLabelText("Password"), "password123");
    await userEvent.click(screen.getByRole("button", { name: /^Sign in$/ }));
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith("/dashboard/trips/import"),
    );
    expect(mocks.signIn.mock.calls[0][0].get("next")).toBe(
      "/dashboard/trips/import",
    );
  });

  it("switches to signup and shows the confirmation-email state", async () => {
    render(<AuthForm />);
    await userEvent.click(
      screen.getByRole("button", { name: "Create an account" }),
    );
    expect(screen.getByLabelText("Full name")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Email address"), "explorer@example.com");
    await userEvent.type(screen.getByLabelText("Username"), "explorer");
    fireEvent.submit(screen.getByLabelText("Full name").closest("form")!);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "confirm your account",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Back to sign in" }),
    );
    expect(
      screen.getByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Email or username")).toHaveValue("explorer@example.com");
  });

  it("sends a reset link and returns to sign-in", async () => {
    render(<AuthForm />);
    await userEvent.click(
      screen.getByRole("button", { name: "Forgot password?" }),
    );
    await userEvent.type(
      screen.getByLabelText("Email address"),
      "explorer@example.com",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Send reset link" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "password reset link",
    );
    expect(mocks.reset).toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByLabelText("Email or username")).toHaveValue("explorer@example.com");
  });

  it("shows rejected credentials and preserves form values", async () => {
    mocks.signIn.mockResolvedValue({
      success: false,
      error: "Invalid credentials",
    });
    render(<AuthForm />);
    await userEvent.type(
      screen.getByLabelText("Email or username"),
      "explorer",
    );
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Invalid credentials",
    );
    expect(screen.getByLabelText("Email or username")).toHaveValue("explorer");
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("handles provider errors and re-enables Google sign-in", async () => {
    render(<AuthForm />);
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Provider unavailable",
    );
    expect(
      screen.getByRole("button", { name: "Continue with Google" }),
    ).toBeEnabled();
  });

  it("displays a recoverable error for a rejected request", async () => {
    mocks.signIn.mockRejectedValue(new Error("offline"));
    render(<AuthForm />);
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent("try again");
  });

  it("ignores repeated submissions while authentication is pending and permits a retry", async () => {
    let finish!: (value: unknown) => void;
    mocks.signIn.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<AuthForm />);
    const form = screen.getByLabelText("Password").closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledTimes(1));
    finish({ success: false, error: "Please retry" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Please retry");
    fireEvent.submit(form);
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledTimes(2));
  });
  it("does not submit email authentication while Google is connecting", async () => {
    let finish!: (value: unknown) => void;
    mocks.oauth.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<AuthForm />);
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    expect(mocks.signIn).not.toHaveBeenCalled();
    finish({ error: { message: "Google unavailable" } });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Google unavailable",
    );
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledTimes(1));
  });
  it("never calls auth providers when preview credentials are missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    render(<AuthForm />);
    await userEvent.click(
      screen.getByRole("button", { name: "Continue with Google" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "unavailable in this preview",
    );
    expect(mocks.oauth).not.toHaveBeenCalled();
  });
  it("follows a changed signup route while remaining on the login page", () => {
    const page = render(<AuthForm initialView="login" />);
    page.rerender(
      <AuthForm
        initialView="signup"
        demoTrip
        nextPath="/dashboard/trips/import"
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Create an account" }),
    ).toBeInTheDocument();
  });

  it("ignores a prior login completion after navigating to signup with a different return path", async () => {
    let finish!: (value: unknown) => void;
    mocks.signIn.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const page = render(
      <AuthForm initialView="login" nextPath="/dashboard/profile" />,
    );
    fireEvent.submit(screen.getByLabelText("Password").closest("form")!);
    await waitFor(() => expect(mocks.signIn).toHaveBeenCalledTimes(1));
    page.rerender(
      <AuthForm
        initialView="signup"
        demoTrip
        nextPath="/dashboard/trips/import"
      />,
    );
    await act(async () => finish({ success: true }));
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Create an account" }),
    ).toBeInTheDocument();
  });
});

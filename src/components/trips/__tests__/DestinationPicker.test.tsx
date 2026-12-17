import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DestinationPicker } from "../DestinationPicker";

const place = {
  id: "place-toronto",
  kind: "place",
  name: "Toronto",
  location: "Toronto, Ontario, Canada",
  latitude: 43.65,
  longitude: -79.38,
  source: "GeoNames",
};
const gpx =
  '<gpx xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>Ravine loop</name><link href="https://www.alltrails.com/trail/canada/ontario/ravine-loop" /></metadata><trk><trkseg><trkpt lat="43.65" lon="-79.38"><ele>100</ele></trkpt><trkpt lat="43.66" lon="-79.38"><ele>125</ele></trkpt></trkseg></trk></gpx>';
function routeFile(text: string | Promise<string> = gpx, name = "route.gpx") {
  const file = new File([gpx], name, { type: "application/gpx+xml" });
  Object.defineProperty(file, "text", { value: () => Promise.resolve(text) });
  return file;
}
describe("hike and place picker", () => {
  const fetcher = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetcher);
    fetcher.mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: [place] }),
    });
  });
  afterEach(() => vi.unstubAllGlobals());
  it("keeps same-name destinations distinct and shows the selected location", async () => {
    const first = { ...place, id: 'island-1', name: 'Algonquin Island', location: 'Algonquin Island, Ontario, Canada · 43.6334, -79.3663' };
    const second = { ...place, kind: 'place' as const, id: 'island-2', name: 'Algonquin Island', latitude: 45.1834, longitude: -80.09967, location: 'Algonquin Island, Ontario, Canada · 45.1834, -80.0997' };
    fetcher.mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [first, second] }) });
    const select = vi.fn();
    const view = render(<DestinationPicker onSelect={select} />);
    await userEvent.type(screen.getByLabelText('Find a hike or place'), 'Algonquin');
    await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    const choice = await screen.findByRole('button', { name: /45.1834, -80.0997/ });
    choice.focus();
    await userEvent.keyboard('{Enter}');
    expect(select).toHaveBeenCalledWith(second);
    view.rerender(<DestinationPicker onSelect={select} selected={second} />);
    expect(screen.getByText(second.location)).toBeInTheDocument();
  });
  it("searches only on request and lets the user select a named place", async () => {
    const select = vi.fn();
    render(<DestinationPicker onSelect={select} />);
    await userEvent.type(
      screen.getByLabelText("Find a hike or place"),
      "Toronto",
    );
    expect(fetcher).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    await userEvent.click(
      await screen.findByRole("button", { name: /Toronto, Ontario, Canada/ }),
    );
    expect(fetcher).toHaveBeenCalledWith(
      "/api/v1/destinations?q=Toronto",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(select).toHaveBeenCalledWith(place);
    expect(
      screen.getByText("Place data: GeoNames via Open-Meteo."),
    ).toBeInTheDocument();
  });
  it("ignores an old response after the search term changes", async () => {
    let finish!: (value: unknown) => void;
    fetcher.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<DestinationPicker onSelect={vi.fn()} />);
    await userEvent.type(
      screen.getByLabelText("Find a hike or place"),
      "Toronto",
    );
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    fireEvent.change(screen.getByLabelText("Find a hike or place"), {
      target: { value: "Ottawa" },
    });
    await act(async () =>
      finish({
        ok: true,
        json: async () => ({ success: true, data: [place] }),
      }),
    );
    expect(
      screen.queryByRole("button", { name: /Toronto, Ontario, Canada/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search" })).toBeEnabled();
  });
  it("reports a provider failure and recovers on retry", async () => {
    fetcher.mockRejectedValueOnce(new Error("Network unavailable"));
    render(<DestinationPicker onSelect={vi.fn()} />);
    await userEvent.type(
      screen.getByLabelText("Find a hike or place"),
      "Toronto",
    );
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Network unavailable",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Retry destination search" }),
    );
    expect(
      await screen.findByRole("button", { name: /Toronto, Ontario, Canada/ }),
    ).toBeEnabled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it.each(["success", "failure"])("keeps keyboard focus on the query through retry %s", async (outcome) => {
    let finish!: (value: unknown) => void;
    fetcher.mockRejectedValueOnce(new Error("Network unavailable"))
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    render(<DestinationPicker onSelect={vi.fn()} />);
    const query = screen.getByLabelText("Find a hike or place");
    await userEvent.type(query, "Toronto{Enter}");
    const retry = await screen.findByRole("button", { name: "Retry destination search" });
    retry.focus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Searching…" })).toBeDisabled();
    expect(query).toHaveFocus();
    expect(query).toHaveValue("Toronto");
    await act(async () => finish(outcome === "success"
      ? { ok: true, json: async () => ({ success: true, data: [place] }) }
      : { ok: false, json: async () => ({ success: false, error: "Still unavailable" }) }));
    expect(query).toHaveFocus();
    if (outcome === "success") {
      expect(screen.getByRole("button", { name: /Toronto, Ontario, Canada/ })).toBeEnabled();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } else {
      expect(screen.getByRole("alert")).toHaveTextContent("Still unavailable");
      screen.getByRole("button", { name: "Retry destination search" }).focus();
      await userEvent.keyboard("{Enter}");
      expect(await screen.findByRole("button", { name: /Toronto, Ontario, Canada/ })).toBeEnabled();
      expect(query).toHaveFocus();
      expect(fetcher).toHaveBeenLastCalledWith("/api/v1/destinations?q=Toronto", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    }
  });
  it("imports a local GPX route with measured distance and elevation without a network request", async () => {
    const select = vi.fn();
    render(<DestinationPicker onSelect={select} />);
    await userEvent.click(screen.getByText("Import a GPX route"));
    await userEvent.upload(
      screen.getByLabelText("GPX route file"),
      routeFile(),
    );
    await waitFor(() =>
      expect(select).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: "hike",
          name: "Ravine loop",
          latitude: 43.65,
          longitude: -79.38,
          elevationGainMeters: 25,
          source: "AllTrails GPX export",
        }),
      ),
    );
    expect(select.mock.calls[0][0].distanceKm).toBeGreaterThan(1);
    expect(fetcher).not.toHaveBeenCalled();
    expect(screen.getByLabelText("GPX route file")).toHaveValue("");
  });
  it("keeps the existing selection when a GPX file is invalid", async () => {
    const select = vi.fn();
    render(
      <DestinationPicker
        onSelect={select}
        selected={{ ...place, kind: "place" }}
      />,
    );
    await userEvent.click(screen.getByText("Import a GPX route"));
    await userEvent.upload(
      screen.getByLabelText("GPX route file"),
      routeFile("<gpx></gpx>"),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/route|points/i);
    expect(select).not.toHaveBeenCalled();
    expect(screen.getByText("Toronto")).toBeInTheDocument();
  });
  it("does not apply a route that finishes reading after unmount", async () => {
    let finish!: (value: string) => void;
    const select = vi.fn();
    const view = render(<DestinationPicker onSelect={select} />);
    await userEvent.click(screen.getByText("Import a GPX route"));
    await userEvent.upload(
      screen.getByLabelText("GPX route file"),
      routeFile(
        new Promise((resolve) => {
          finish = resolve;
        }),
      ),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Reading route");
    view.unmount();
    await act(async () => finish(gpx));
    expect(select).not.toHaveBeenCalled();
  });
  it("locks import and search controls during a pending save", () => {
    render(<DestinationPicker onSelect={vi.fn()} disabled />);
    expect(screen.getByLabelText("Find a hike or place")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
    expect(screen.getByLabelText("GPX route file")).toBeDisabled();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects oversized GPX before reading or searching", async () => {
    const select = vi.fn();
    const file = routeFile();
    const read = vi.fn();
    Object.defineProperty(file, "size", { value: 2 * 1024 * 1024 + 1 });
    // The size check must run before the file reader.
    const oversized = new File([""], "large.gpx", {
      type: "application/gpx+xml",
    });
    Object.defineProperty(oversized, "size", { value: file.size });
    Object.defineProperty(oversized, "text", { value: read });
    render(<DestinationPicker onSelect={select} />);
    await userEvent.click(screen.getByText("Import a GPX route"));
    await userEvent.upload(screen.getByLabelText("GPX route file"), oversized);
    expect(await screen.findByRole("alert")).toHaveTextContent("under 2 MB");
    expect(read).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("hides a search response that finishes while the form is disabled", async () => {
    let finish!: (value: unknown) => void;
    fetcher.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const select = vi.fn();
    const view = render(<DestinationPicker onSelect={select} />);
    await userEvent.type(
      screen.getByLabelText("Find a hike or place"),
      "Toronto",
    );
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    view.rerender(<DestinationPicker onSelect={select} disabled />);
    await act(async () =>
      finish({
        ok: true,
        json: async () => ({ success: true, data: [place] }),
      }),
    );
    view.rerender(<DestinationPicker onSelect={select} />);
    expect(
      screen.queryByRole("button", { name: /Toronto, Ontario, Canada/ }),
    ).not.toBeInTheDocument();
    expect(select).not.toHaveBeenCalled();
  });
});

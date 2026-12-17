import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { FriendClosetView } from "../FriendClosetView";
const mocks = vi.hoisted(() => ({ page: vi.fn() }));
vi.mock("@/app/actions/gear", () => ({ getFriendClosetPage: mocks.page }));
vi.mock("@/components/safety/UserSafetyControls", () => ({
  UserSafetyControls: () => null,
}));
vi.mock("../ClosetTripPicker", () => ({
  ClosetTripPicker: ({ gearIds }: { gearIds: string[] }) => (
    <div>Selected IDs: {gearIds.join(",")}</div>
  ),
}));
const item = (id: string) => ({
  id,
  name: id,
  brand: null,
  weightGrams: 100,
  imageUrl: null,
  condition: "GOOD",
  category: { id: "gear", name: "Gear" },
  marketplaceStatus: null,
});
const props = {
  profile: {
    id: "friend",
    username: "friend",
    fullName: "Friend",
    avatarUrl: null,
  },
  viewerId: "viewer",
  items: [item("Tent")],
  nextCursor: "page2",
};
beforeEach(() => mocks.page.mockReset());
it("appends bounded pages, deduplicates and preserves selection across pages", async () => {
  mocks.page.mockResolvedValue({
    success: true,
    data: [item("Tent"), item("Stove")],
    nextCursor: null,
  });
  render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await screen.findByLabelText("Select Stove");
  expect(screen.getAllByLabelText("Select Tent")).toHaveLength(1);
  expect(screen.getByLabelText("Select Tent")).toBeChecked();
  await userEvent.click(screen.getByLabelText("Select Stove"));
  await userEvent.click(screen.getByRole("button", { name: "Add to a trip" }));
  expect(screen.getByText("Selected IDs: Tent,Stove")).toBeInTheDocument();
  expect(mocks.page).toHaveBeenCalledWith("friend", "page2");
});
it("keeps loaded selection on transient failure and retries the same cursor", async () => {
  mocks.page.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    success: true,
    data: [item("Stove")],
    nextCursor: null,
  });
  render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await screen.findByRole("alert");
  expect(screen.getByLabelText("Select Tent")).toBeChecked();
  await userEvent.click(
    screen.getByRole("button", { name: "Try loading more gear again" }),
  );
  await screen.findByLabelText("Select Stove");
  expect(mocks.page.mock.calls).toEqual([
    ["friend", "page2"],
    ["friend", "page2"],
  ]);
});
it.each(["FORBIDDEN", "NOT_FOUND", "UNAUTHENTICATED"])(
  "clears private gear and selection on %s",
  async (code) => {
    mocks.page.mockResolvedValue({
      success: false,
      code,
      error: "This closet is unavailable.",
    });
    render(<FriendClosetView {...props} />);
    await userEvent.click(screen.getByLabelText("Select Tent"));
    await userEvent.click(
      screen.getByRole("button", { name: "Load more gear" }),
    );
    await screen.findByRole("alert");
    expect(screen.queryByText("Tent")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Selected gear" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Load more gear" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Plan a trip together" }),
    ).not.toBeInTheDocument();
  },
);
it("ignores the previous account page and clears its selection on account switch", async () => {
  let finish!: (value: unknown) => void;
  mocks.page.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const page = render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  fireEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  page.rerender(<FriendClosetView {...props} viewerId="new-viewer" />);
  expect(screen.getByLabelText("Select Tent")).not.toBeChecked();
  await act(async () =>
    finish({
      success: true,
      data: [item("Old private gear")],
      nextCursor: null,
    }),
  );
  expect(screen.queryByText("Old private gear")).not.toBeInTheDocument();
});

it("does not append an old page after a fresh authorized snapshot arrives", async () => {
  let finish!: (value: unknown) => void;
  mocks.page.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const page = render(<FriendClosetView {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await waitFor(() => expect(finish).toBeTypeOf("function"));
  page.rerender(
    <FriendClosetView
      {...props}
      items={[item("Fresh gear")]}
      nextCursor="new-page"
    />,
  );
  await act(async () =>
    finish({
      success: true,
      data: [item("Old private gear")],
      nextCursor: null,
    }),
  );
  expect(screen.queryByText("Old private gear")).not.toBeInTheDocument();
  expect(screen.getByText("Fresh gear")).toBeInTheDocument();
});

it("allows the fresh snapshot to load while an old page hangs and ignores its finalizer", async () => {
  let oldFinish!: (value: unknown) => void;
  let newFinish!: (value: unknown) => void;
  mocks.page
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          oldFinish = resolve;
        }),
    )
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          newFinish = resolve;
        }),
    );
  const page = render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  page.rerender(
    <FriendClosetView
      {...props}
      items={[item("Fresh gear")]}
      nextCursor="fresh-page"
    />,
  );
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  expect(mocks.page).toHaveBeenCalledTimes(2);
  await act(async () =>
    oldFinish({ success: true, data: [item("Old gear")], nextCursor: null }),
  );
  expect(screen.getByRole("button", { name: "Loading…" })).toBeDisabled();
  await act(async () =>
    newFinish({ success: true, data: [item("New gear")], nextCursor: null }),
  );
  expect(screen.getByText("New gear")).toBeInTheDocument();
  expect(screen.queryByText("Old gear")).not.toBeInTheDocument();
});
it("restores access for a fresh authorized snapshot without resurrecting old selection", async () => {
  mocks.page.mockResolvedValueOnce({
    success: false,
    code: "FORBIDDEN",
    error: "Unavailable",
  });
  const page = render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await screen.findByRole("alert");
  page.rerender(
    <FriendClosetView
      {...props}
      items={[item("Tent")]}
      nextCursor="fresh-page"
    />,
  );
  expect(screen.getByLabelText("Select Tent")).not.toBeChecked();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Load more gear" }),
  ).not.toBeDisabled();
  await userEvent.click(screen.getByLabelText("Select Tent"));
  expect(screen.getByLabelText("Select Tent")).toBeChecked();
});
it("prunes removed or retired selected gear so readding it does not restore old choices", async () => {
  const page = render(<FriendClosetView {...props} />);
  await userEvent.click(screen.getByLabelText("Select Tent"));
  await userEvent.click(screen.getByRole("button", { name: "Add to a trip" }));
  page.rerender(
    <FriendClosetView
      {...props}
      items={[{ ...item("Tent"), condition: "RETIRED" }]}
      nextCursor={null}
    />,
  );
  expect(screen.queryByText("Selected IDs: Tent")).not.toBeInTheDocument();
  page.rerender(
    <FriendClosetView {...props} items={[item("Tent")]} nextCursor={null} />,
  );
  expect(screen.getByLabelText("Select Tent")).not.toBeChecked();
  await userEvent.click(screen.getByLabelText("Select Tent"));
  page.rerender(<FriendClosetView {...props} items={[]} nextCursor={null} />);
  page.rerender(
    <FriendClosetView {...props} items={[item("Tent")]} nextCursor={null} />,
  );
  expect(screen.getByLabelText("Select Tent")).not.toBeChecked();
});

it('searches the entire closet and preserves selected snapshots across filters', async () => {
  mocks.page.mockResolvedValue({success:true,data:[item('Rare stove')],nextCursor:null,total:1,categoryCounts:[{id:'gear',name:'Gear',count:1}]});
  render(<FriendClosetView {...props} total={65} categoryCounts={[{id:'gear',name:'Gear',count:65}]} />);
  await userEvent.click(screen.getByLabelText('Select Tent'));
  fireEvent.change(screen.getByRole('searchbox',{name:'Search closet'}),{target:{value:'Rare'}});
  expect(screen.queryByText('No matching gear.')).not.toBeInTheDocument();
  await screen.findByLabelText('Select Rare stove');
  expect(mocks.page).toHaveBeenCalledWith('friend',undefined,{query:'Rare',category:''});
  expect(screen.getByRole('region',{name:'Selected gear'})).toHaveTextContent('Tent');
  expect(screen.getByText('1 item found')).toBeInTheDocument();
});
it('binds pagination to server filters and discards a late previous-filter result', async () => {
  let finish!: (value:unknown)=>void;
  mocks.page.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce({success:true,data:[item('Stove')],nextCursor:'filtered2',total:31,categoryCounts:[{id:'gear',name:'Gear',count:31}]}).mockResolvedValueOnce({success:true,data:[item('Other stove')],nextCursor:null,total:31,categoryCounts:[{id:'gear',name:'Gear',count:31}]});
  render(<FriendClosetView {...props} total={65} categoryCounts={[{id:'gear',name:'Gear',count:65}]} />);
  fireEvent.change(screen.getByRole('searchbox',{name:'Search closet'}),{target:{value:'Tent'}});
  await waitFor(()=>expect(finish).toBeTypeOf('function'));
  fireEvent.change(screen.getByRole('searchbox',{name:'Search closet'}),{target:{value:'Stove'}});
  await screen.findByLabelText('Select Stove');
  await act(async()=>finish({success:true,data:[item('Old tent')],nextCursor:null,total:1,categoryCounts:[]}));
  expect(screen.queryByText('Old tent')).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button',{name:'Load more gear'}));
  await screen.findByLabelText('Select Other stove');
  expect(mocks.page).toHaveBeenLastCalledWith('friend','filtered2',{query:'Stove',category:''});
});
it('retries a failed first-page search and clears snapshots on definitive denial', async()=>{
  mocks.page.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({success:false,code:'FORBIDDEN',error:'Unavailable'});
  render(<FriendClosetView {...props} total={65} categoryCounts={[{id:'gear',name:'Gear',count:65}]} />);
  await userEvent.click(screen.getByLabelText('Select Tent'));
  fireEvent.change(screen.getByRole('searchbox',{name:'Search closet'}),{target:{value:'Stove'}});
  await screen.findByRole('alert');
  expect(screen.getByRole('status')).toHaveTextContent('Search unavailable. Try again.');
  expect(screen.queryByText('Searching closet…')).not.toBeInTheDocument();
  expect(screen.getByRole('region',{name:'Selected gear'})).toHaveTextContent('Tent');
  fireEvent.click(screen.getByRole('button',{name:'Try loading more gear again'}));
  await waitFor(()=>expect(screen.queryByRole('region',{name:'Selected gear'})).not.toBeInTheDocument());
  expect(mocks.page.mock.calls).toEqual([['friend',undefined,{query:'Stove',category:''}],['friend',undefined,{query:'Stove',category:''}]]);
});

it('cancels a typed search cleared before debounce without leaving loading or retry controls stuck', async()=>{
 render(<FriendClosetView {...props} total={65} categoryCounts={[{id:'gear',name:'Gear',count:65}]} />);
 fireEvent.change(screen.getByRole('searchbox',{name:'Search closet'}),{target:{value:'Stove'}});
 fireEvent.change(screen.getByRole('searchbox',{name:'Search closet'}),{target:{value:''}});
 await new Promise(resolve=>setTimeout(resolve,350));
 expect(mocks.page).not.toHaveBeenCalled();expect(screen.getByLabelText('Select Tent')).toBeInTheDocument();expect(screen.getByRole('button',{name:'Load more gear'})).toBeEnabled();
});

it("accepts pages and access denial after a server refresh resets local filters", async () => {
  mocks.page
    .mockResolvedValueOnce({
      success: true, data: [item("Stove")], nextCursor: null,
      total: 1, categoryCounts: [{ id: "gear", name: "Gear", count: 1 }],
    })
    .mockResolvedValueOnce({
      success: true, data: [item("Fresh page gear")], nextCursor: "fresh-page3",
      total: 65, categoryCounts: [{ id: "gear", name: "Gear", count: 65 }],
    })
    .mockResolvedValueOnce({
      success: false, code: "FORBIDDEN", error: "This closet is unavailable.",
    });
  const page = render(<FriendClosetView {...props} total={65} />);
  fireEvent.change(screen.getByRole("searchbox", { name: "Search closet" }), {
    target: { value: "Stove" },
  });
  await screen.findByLabelText("Select Stove");
  page.rerender(
    <FriendClosetView {...props} items={[item("Fresh tent")]} nextCursor="fresh-page2" total={65} />,
  );
  expect(screen.getByRole("searchbox", { name: "Search closet" })).toHaveValue("");
  await userEvent.click(screen.getByLabelText("Select Fresh tent"));
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await screen.findByLabelText("Select Fresh page gear");
  expect(mocks.page).toHaveBeenLastCalledWith("friend", "fresh-page2", { query: "", category: "" });
  expect(screen.getByLabelText("Select Fresh tent")).toBeChecked();
  await userEvent.click(screen.getByRole("button", { name: "Load more gear" }));
  await screen.findByRole("alert");
  expect(mocks.page).toHaveBeenLastCalledWith("friend", "fresh-page3", { query: "", category: "" });
  expect(screen.queryByLabelText("Select Fresh tent")).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Select Fresh page gear")).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Selected gear" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Load more gear" })).not.toBeInTheDocument();
});

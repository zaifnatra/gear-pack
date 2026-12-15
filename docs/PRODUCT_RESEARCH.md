# GearPack product research

Research date: December 14, 2026. Audience: organizers of small hiking groups, particularly overnight trips where equipment is shared or borrowed.

## Decision

Make GearPack a **simple crew packing plan that stays understandable when people or equipment change**.

The core journey is: create a trip → add or claim gear → confirm who brings it → pack → reuse what worked. The first screen should help people resume that journey. Inventory management supports it; a social feed and an AI assistant should not compete for attention.

The earlier idea of shared group requirements is useful but insufficiently distinctive. Hikeset already describes that workflow. Our next hypothesis is to handle the handoff between **gear owner, carrier, and the people relying on it**, including explicit reconfirmation after a change. This is a proposed advantage, not a claim that no competitor offers it.

## Method and limits

This is desk research: public product pages, two relevant community discussions, and established usability guidance, combined with inspection of GearPack's code and local UI. No competitors' authenticated products were tested; advertised features may differ from actual behavior. Community posts are anecdotes, not a representative demand study. We have not interviewed users or measured production behavior.

The implementation decisions below reduce observed interface complexity. Automated tests and responsive inspection verify behavior and layout; only task-based sessions with real organizers can establish improved usability.

## Competitive landscape

| Product or alternative                     | Verified public positioning                                                                                                                       | Implication for GearPack                                                                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [Hikeset](https://hikeset.com/)            | Group routes, email invitations, organizer-defined gear requirements, personal gear sets linked to a trip, and coverage/missing-owner visibility. | Group packing and coverage cannot be our sole uniqueness claim. Avoid building a second route planner.                                        |
| [Packstack](https://www.packstack.io/)     | Gear closet, quantities, multiple packs per trip, weight analysis, reusable kits, sharing, and connected AI assistants.                           | A more attractive inventory, weight chart, or AI integration is insufficient differentiation.                                                 |
| [PackWizard](https://www.packwizard.com/)  | Gear catalog, list creation and sharing, weight-saving suggestions, and browsing other packs.                                                     | Do not compete on catalog size or generic lighter-gear recommendations in the first release.                                                  |
| [Packalong](https://packalong.app/)        | Shared/private packing, link invitations, no-account participation, offline operation, and expenses.                                              | A collaborative list is crowded territory; participation friction is a serious competitive disadvantage.                                      |
| [PAKT](https://paktogether.app/en/)        | Shared packing, schedules, expenses, and an activity feed of changes.                                                                             | “One app for the whole trip” and a generic activity feed are also weak differentiation.                                                       |
| Google Sheets, Forms, Keep, and group chat | Participants in the community discussions describe using these existing tools and resisting another app.                                          | The competitor is often the group's current habit. An invitee should not need to inventory every possession or learn a new dashboard to help. |

This comparison intentionally does not label absent features as proof of an exclusive opportunity. It compares what the inspected public pages say, not every capability their products might have.

## What people describe

[A CampingGear discussion about shared packing](https://www.reddit.com/r/CampingGear/comments/1itp48n/an_app_for_packing_shared_gear_when_camping_in/) describes duplicate pots/stoves alongside overlooked small items, and says a spreadsheet helped but participation was burdensome. Several replies prefer Google tools or a group chat and reject another installed app.

[A first group-backpacking discussion](https://www.reddit.com/r/backpacking/comments/180aa3n/) describes uncertainty about which equipment each person needs and which can be shared. Replies emphasize clear assignments and splitting shared equipment rather than everyone obtaining a solo kit.

These suggest two competing forces: coordination can be painful, but the solution must be lighter than the process it replaces. The strongest problem to test is **unclear or stale commitments**, not whether people want more planning features.

## Hypothesized differentiated workflow

### 1. Start from a need, not an inventory project

An organizer writes “shared tent” or “cooking setup.” A participant can offer what they will bring without importing a whole closet. Linking a real gear item adds measurements and reuse later. Requirements and capacities must be explicit and user-confirmed; names alone do not prove coverage.

### 2. Separate ownership, carrying, and reliance

Alex owns the tent; Sam carries it; two other people plan to sleep in it. One checkbox cannot represent all three commitments. Borrowed equipment needs a handoff confirmation even if its owner is not hiking.

The current first slice now flags shared gear whose owner is absent from the accepted crew, even when a carrier is assigned and the entry is packed. It asks the crew to check borrowing or handoff arrangements. It does not declare the gear unavailable or automatically undo a packing confirmation.

### 3. Show the impact of a change

When Sam leaves, show the affected equipment and the exact decisions to revisit. A future confirmed-plan revision can distinguish “still confirmed,” “changed since you confirmed,” and “needs a new carrier.” Notify only affected people. This needs persisted revisions and explicit commitments; the current computed crew check is not that full system.

### 4. Make the next trip easier

Preserve the completed manifest, ownership and carrier commitments, and three optional post-trip answers: used, unnecessary, missing. Reuse the crew's confirmed setup and ask only about differences. Historical snapshots are essential because live closet edits currently change old trip records.

```mermaid
flowchart LR
    Need[Shared equipment need] --> Offer[Someone offers gear]
    Offer --> Handoff[Owner and carrier confirm]
    Handoff --> Plan[Confirmed crew plan]
    Change[Person or gear changes] --> Impact[Only affected commitments reopen]
    Plan --> Change
    Impact --> Handoff
    Plan --> Trip[Completed manifest]
    Trip --> Learn[Optional used / missing / unnecessary feedback]
    Learn --> Reuse[Next trip starts from this crew's setup]
    Reuse --> Need
```

The potential moat is better repeat-trip coordination through the crew's own history. The feature itself is copyable. Retention, useful accumulated context, and consistently easier participation would be the evidence of an advantage. Keep private group histories private; community recommendations can wait.

## Usability principles applied

[Nielsen Norman Group's progressive-disclosure guidance](https://www.nngroup.com/articles/progressive-disclosure/) recommends exposing the common choices first and making advanced options clearly discoverable. Its [recognition guidance](https://www.nngroup.com/articles/recognition-and-recall/) supports visible labels and context that help users resume work without remembering hidden commands.

Applied to GearPack:

| Before                                                                                                             | Change implemented                                                                                                     | Purpose                                                                                        |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Basecamp has four metric tiles, multiple quick links, a friend feed, and competing hero actions.                   | One dominant next-trip action, upcoming trip cards, an invitation notice only when needed, and a compact closet link.  | Reduce competing destinations and make resuming a packing plan obvious.                        |
| Creating a trip shows ten fields and a separate PackBot splash.                                                    | Five core fields; the other five live under “Route details (optional).” PackBot opens directly from one optional link. | Let an organizer start without completing every detail or choosing an AI workflow.             |
| First-trip CTA opens the list, requiring another create action.                                                    | `/dashboard/trips?create=true` opens the creation dialog; successful creation opens the actual trip.                   | Remove an intermediate step in the first-trip journey.                                         |
| Personal gear is hidden behind a generic closet-match recommendation section.                                      | One real packing list with “Shared gear” and “My gear” views, explicit carrier names, and a “Hide packed” control.     | Show nominated gear and real packing state instead of implying that owned equipment is packed. |
| Add-gear selection includes equipment already on the trip.                                                         | Already-listed gear is hidden; empty closets get a link to add equipment; personal/shared mode is explicit.            | Prevent confusing duplicate selection and preserve the user's chosen packing context.          |
| Crew check leads with large weight charts.                                                                         | Unresolved decisions first; weights are available in a native disclosure. Missing providers trigger a handoff check.   | Prioritize decisions while retaining optional quantitative detail.                             |
| Trip pages show blank statistics, empty descriptions, generic advice, and route/provider content in the main flow. | Packing first; route details and weather are secondary; no empty description panel or proprietary route-link label.    | Remove information that does not help the immediate task.                                      |
| Carrier identity is an avatar, and invited people can look like joined participants.                               | Text names for carriers and explicit joined/invited/declined roster labels.                                            | Remove ambiguity without requiring hover or prior knowledge.                                   |
| Collapsed navigation depends on icons.                                                                             | Preserved the original expanding sidebar and added native text tooltips.                                               | Keep the requested UI identity while helping recognition.                                      |

The welcome screen keeps the original photograph and layout, with concrete wording about who brings what. Marketing superlatives and “all in one place” copy have been removed from the main flow. Friend and messaging functions remain available through navigation; they no longer occupy the default dashboard.

## Deliberately deferred

- A public social feed, achievement badges, or streaks. Marketplace scope changed at the user’s request: a first local-pickup release is implemented with reservations and chat; online checkout and platform fees remain deferred.
- A huge gear catalog or competing mapping/navigation system.
- Automatic “safe/ready” scores, inferred equipment capabilities, or silent removal of redundant gear.
- Checkout, native apps, or more assistant UI before the core workflow is used on real trips.
- Anonymous live mutations. Low-friction invite review and claim flows require scoped, revocable access and a clear identity model; authentication cannot simply be removed.

## Research and release experiments

1. **Five organizer walkthroughs.** Have people show how they planned their last trip. Ask what changed near departure, who chased confirmations, and where the source of truth lived. Seek actual documents and behavior rather than feature wish lists.
2. **Five crew task sessions.** Create an overnight trip, add two shared items, find one's carrier, and identify what changes when a carrier/provider leaves. Observe without teaching the UI. Record completion, wrong turns, and requests for help.
3. **Participation test.** Compare the current signup-and-closet path with a prototype of opening an invite and offering one item. Prototype testing must not imply the guest access system already exists.
4. **Real-trip pilot.** Recruit ten crews, with an initial decision target of five completing a trip and three choosing GearPack for their next trip. These are pilot thresholds, not industry benchmarks.

Measure time to the first shared commitment, invitation acceptance, corrected/missed assignments, reconfirmation after changes, and repeat-trip use. Compare organizer-reported coordination effort with their previous process. Automated tests cannot establish these outcomes.

If the simpler app still feels like more work than a sheet, prioritize participation and import before adding optimization. If people value only weight tracking, revisit the audience choice. Deployment requirements remain in [DEPLOYMENT.md](DEPLOYMENT.md).

## Marketplace scope update

The marketplace is a supporting gear-reuse workflow, not the primary differentiation claim. This release uses closet snapshots, public discovery, 24-hour holds, buyer–seller chat, and seller-confirmed pickup with no fee. This is implementation scope agreed with the user, not validated marketplace demand. Supply density, moderation, fraud handling, and organizer adoption need a controlled pilot before broad public launch.

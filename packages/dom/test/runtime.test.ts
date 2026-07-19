import { Context, Effect, Stream } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Component, Dom, Element, Event, Update, type Mounted } from "../src";

const waitForState = async <State>(
  mounted: Mounted<State>,
  predicate: (state: State) => boolean,
): Promise<State> => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const state = await Effect.runPromise(mounted.state);
    if (predicate(state)) return state;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Timed out waiting for state");
};

const host = (): HTMLDivElement => {
  const element = document.createElement("div");
  document.body.append(element);
  return element;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe("DOM runtime", () => {
  it("resolves callable element constructors from an overrideable Context", async () => {
    const liveButton = Context.get(Element.liveContext, Element.Button);
    const decoratedButton: Context.Service.Shape<typeof Element.Button> = (
      props,
    ) =>
      liveButton({
        ...props,
        data: { ...props.data, renderer: "decorated" },
      });
    const elementContext = Element.liveContext.pipe(
      Context.add(Element.Button, decoratedButton),
    );
    const component = Component.make({ label: "Save" }, ({ label }) =>
      Element.Button({ content: label }),
    );

    const root = host();
    const mounted = await Effect.runPromise(
      Dom.mount(root, component, { elementContext }),
    );

    expect(root.querySelector("button")?.dataset.renderer).toBe("decorated");
    await Effect.runPromise(mounted.unmount);
  });

  it("serializes rapid event updates against the latest state", async () => {
    const increment = Event.target<HTMLButtonElement>("increment");
    const decrement = Event.target<HTMLButtonElement>("decrement");
    const counter = Component.make(
      { count: 0 },
      ({ count }) =>
        Element.Div({
          content: [
            Element.P({ data: { testid: "count" }, content: count }),
            Element.Button({
              _id: increment,
              event: { click: true },
              content: "+",
            }),
            Element.Button({
              _id: decrement,
              event: { click: true },
              content: "-",
            }),
          ],
        }),
      (events, update) =>
        Stream.merge(
          events
            .click(increment)
            .pipe(
              Stream.map(() =>
                update.modify(
                  (state) => ({ ...state, count: state.count + 1 }),
                  { label: "increment" },
                ),
              ),
            ),
          events
            .click(decrement)
            .pipe(
              Stream.map(() =>
                update.modify(
                  (state) => ({ ...state, count: state.count - 1 }),
                  { label: "decrement" },
                ),
              ),
            ),
        ),
    );

    const root = host();
    const mounted = await Effect.runPromise(Dom.mount(root, counter));
    const buttons = root.querySelectorAll("button");
    const plus = buttons.item(0) as HTMLButtonElement;
    const minus = buttons.item(1) as HTMLButtonElement;

    plus.click();
    plus.click();
    plus.click();
    minus.click();

    const state = await waitForState(mounted, ({ count }) => count === 2);
    expect(state.count).toBe(2);
    expect(root.querySelector('[data-testid="count"]')?.textContent).toBe("2");

    await Effect.runPromise(mounted.unmount);
  });

  it("preserves native once semantics across a render", async () => {
    const increment = Event.target<HTMLButtonElement>("increment-once");
    const counter = Component.make(
      { count: 0 },
      ({ count }) =>
        Element.Button({
          _id: increment,
          event: { click: { once: true } },
          content: count,
        }),
      (events, update) =>
        events
          .click(increment)
          .pipe(
            Stream.map(() =>
              update.modify((state) => ({ count: state.count + 1 })),
            ),
          ),
    );

    const root = host();
    const mounted = await Effect.runPromise(Dom.mount(root, counter));
    const button = root.querySelector("button") as HTMLButtonElement;
    button.click();
    await waitForState(mounted, ({ count }) => count === 1);
    button.click();
    await new Promise<void>((resolve) => setTimeout(resolve, 5));

    expect(await Effect.runPromise(mounted.state)).toEqual({ count: 1 });
    expect(root.firstElementChild).toBe(button);
    await Effect.runPromise(mounted.unmount);
  });

  it("snapshots input values and retains the focused DOM node", async () => {
    const nameInput = Event.target<HTMLInputElement>("name");
    const form = Component.make(
      { name: "Ada" },
      ({ name }) =>
        Element.Div({
          content: [
            Element.Input({
              _id: nameInput,
              event: { input: true },
              value: name,
            }),
            Element.P({ content: name }),
          ],
        }),
      (events, update) =>
        events
          .input(nameInput)
          .pipe(
            Stream.map((event) =>
              update.modify((state) => ({ ...state, name: event.value })),
            ),
          ),
    );

    const root = host();
    const mounted = await Effect.runPromise(Dom.mount(root, form));
    const input = root.querySelector("input") as HTMLInputElement;
    input.focus();
    input.value = "Grace";
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));

    await waitForState(mounted, ({ name }) => name === "Grace");
    expect(root.querySelector("input")).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(root.querySelector("p")?.textContent).toBe("Grace");
    await Effect.runPromise(mounted.unmount);
  });

  it("reorders keyed children without recreating them", async () => {
    const list = Component.make(
      { items: ["a", "b", "c"] as ReadonlyArray<string> },
      ({ items }) =>
        Element.Ul({
          content: items.map((item) =>
            Element.Li({ key: item, data: { item }, content: item }),
          ),
        }),
    );

    const root = host();
    const mounted = await Effect.runPromise(Dom.mount(root, list));
    const before = new Map(
      Array.from(root.querySelectorAll("li"), (item) => [
        item.dataset.item,
        item,
      ]),
    );
    await Effect.runPromise(
      mounted.dispatch(
        Update.modify((state) => ({
          ...state,
          items: [...state.items].reverse(),
        })),
      ),
    );
    await waitForState(mounted, ({ items }) => items[0] === "c");

    const after = Array.from(root.querySelectorAll("li"));
    expect(after.map((item) => item.textContent)).toEqual(["c", "b", "a"]);
    expect(after[0]).toBe(before.get("c"));
    expect(after[2]).toBe(before.get("a"));
    await Effect.runPromise(mounted.unmount);
  });

  it("reports reducer faults without committing a bad state", async () => {
    const onFault = vi.fn();
    const component = Component.make({ count: 0 }, ({ count }) =>
      Element.P({ content: count }),
    );
    const root = host();
    const mounted = await Effect.runPromise(
      Dom.mount(root, component, { onFault }),
    );

    await Effect.runPromise(
      mounted.dispatch(
        Update.modify<{ count: number }>(
          () => {
            throw new Error("bad reducer");
          },
          { label: "bad" },
        ),
      ),
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 5));

    expect(await Effect.runPromise(mounted.state)).toEqual({ count: 0 });
    expect(root.textContent).toBe("0");
    expect(onFault).toHaveBeenCalledWith(
      expect.objectContaining({ phase: "update", updateLabel: "bad" }),
    );
    await Effect.runPromise(mounted.unmount);
  });

  it("ends ownership and rejects updates after unmount", async () => {
    const root = host();
    const component = Component.make({ count: 0 }, ({ count }) =>
      Element.P({ content: count }),
    );
    const mounted = await Effect.runPromise(Dom.mount(root, component));

    await Effect.runPromise(mounted.unmount);
    expect(root.childNodes).toHaveLength(0);
    expect(
      await Effect.runPromise(
        mounted.dispatch(
          Update.modify((state) => ({ count: state.count + 1 })),
        ),
      ),
    ).toBe(false);
  });
});

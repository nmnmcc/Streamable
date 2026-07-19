import { Context, Effect, Stream } from "effect";
import { Component, Element, Event, Update } from "../src";

type Equal<Left, Right> =
  (<Value>() => Value extends Left ? 1 : 2) extends <
    Value,
  >() => Value extends Right ? 1 : 2
    ? true
    : false;
type Expect<Value extends true> = Value;

const input = Event.target<HTMLInputElement>("input");
const button = Event.target<HTMLButtonElement>("button");

Element.Input({ _id: input, event: { input: true }, value: "ok" });
const buttonView = Element.Button({
  _id: button,
  event: { click: true },
  content: "ok",
});
const nestedView = Element.Div({
  content: [Element.P({ content: "label" }), buttonView],
});

type ButtonRequirement = Expect<
  Equal<Effect.Services<typeof buttonView>, Element.Button>
>;
type NestedRequirements = Expect<
  Equal<
    Effect.Services<typeof nestedView>,
    Element.Div | Element.P | Element.Button
  >
>;

const buttonService: Context.Service<
  Element.Button,
  Context.Service.Shape<typeof Element.Button>
> = Element.Button;

void buttonService;

// @ts-expect-error A button target cannot be attached to an input element.
Element.Input({ _id: button, event: { input: true }, value: "bad" });

// @ts-expect-error Event declarations always require a logical source id.
Element.Button({ event: { click: true }, content: "bad" });

const events = new Event.Events(Stream.empty);
events.input(input).pipe(
  Stream.map((event) => {
    const value: string = event.value;
    const currentTarget: HTMLInputElement = event.currentTarget;
    return [value, currentTarget] as const;
  }),
);

Component.make(
  { count: 0 },
  ({ count }) => Element.P({ content: count }),
  (_events, update) =>
    Stream.make(update.modify((state) => ({ count: state.count + 1 }))),
);

const invalidHandler = () => Stream.fail("unhandled");

Component.make(
  { count: 0 },
  ({ count }) => Element.P({ content: count }),
  // @ts-expect-error Recoverable handler failures must be mapped back to Update.
  invalidHandler,
);

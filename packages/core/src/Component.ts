import { Effect, Stream } from "effect";
import type { Maker, Update } from "./Update.js";

const TypeId = Symbol.for("streamable/Component");

/**
 * Renderer-independent Elm-style component contract.
 *
 * `View` and `Events` are platform types. The DOM package specializes both
 * without making the core package depend on browser globals.
 */
export interface Component<
  State,
  View,
  Events,
  ViewError = never,
  ViewRequirements = never,
  HandleRequirements = never,
> {
  readonly [TypeId]: typeof TypeId;
  readonly initial: State;
  readonly view: (
    state: State,
  ) => Effect.Effect<View, ViewError, ViewRequirements>;
  readonly handle: (
    events: Events,
    update: Maker<State>,
  ) => Stream.Stream<Update<State>, never, HandleRequirements>;
}

export const make = <
  State,
  View,
  Events,
  ViewError = never,
  ViewRequirements = never,
  HandleRequirements = never,
>(
  initial: State,
  view: (state: State) => Effect.Effect<View, ViewError, ViewRequirements>,
  handle: (
    events: Events,
    update: Maker<State>,
  ) => Stream.Stream<Update<State>, never, HandleRequirements>,
): Component<
  State,
  View,
  Events,
  ViewError,
  ViewRequirements,
  HandleRequirements
> =>
  Object.freeze({
    [TypeId]: TypeId,
    initial,
    view,
    handle,
  });

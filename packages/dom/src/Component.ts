import {
  Component as CoreComponent,
  type ComponentType,
  type UpdateMaker,
  type UpdateType,
} from "@streamable/core";
import { Effect, Stream } from "effect";
import type { Events } from "./Event.js";
import type { VNode } from "./VNode.js";

export type Component<
  State,
  ViewError = never,
  ViewRequirements = never,
  HandleRequirements = never,
> = ComponentType<
  State,
  VNode,
  Events,
  ViewError,
  ViewRequirements,
  HandleRequirements
>;

export function make<
  State,
  ViewEffect extends Effect.Effect<VNode, unknown, unknown>,
>(
  initial: State,
  view: (state: State) => ViewEffect,
): Component<State, Effect.Error<ViewEffect>, Effect.Services<ViewEffect>>;

export function make<
  State,
  ViewEffect extends Effect.Effect<VNode, unknown, unknown>,
  HandleRequirements,
>(
  initial: State,
  view: (state: State) => ViewEffect,
  handle: (
    events: Events,
    update: UpdateMaker<State>,
  ) => Stream.Stream<UpdateType<State>, never, HandleRequirements>,
): Component<
  State,
  Effect.Error<ViewEffect>,
  Effect.Services<ViewEffect>,
  HandleRequirements
>;

export function make<State, ViewError, ViewRequirements, HandleRequirements>(
  initial: State,
  view: (state: State) => Effect.Effect<VNode, ViewError, ViewRequirements>,
  handle: (
    events: Events,
    update: UpdateMaker<State>,
  ) => Stream.Stream<UpdateType<State>, never, HandleRequirements> = () =>
    Stream.empty,
): Component<State, ViewError, ViewRequirements, HandleRequirements> {
  return CoreComponent.make(initial, view, handle);
}

import { Update as CoreUpdate, type UpdateType } from "@streamable/core";
import {
  Cause,
  Context,
  Effect,
  Exit,
  PubSub,
  Queue,
  Ref,
  Scope,
  Stream,
} from "effect";
import type { Component } from "./Component.js";
import * as Element from "./Element.js";
import type { DomEvent } from "./Event.js";
import { Events } from "./Event.js";
import * as Renderer from "./internal/domRenderer.js";
import type { VNode } from "./VNode.js";

export type RuntimePhase = "handle" | "update" | "view" | "patch";

export interface RuntimeFault {
  readonly _tag: "RuntimeFault";
  readonly phase: RuntimePhase;
  readonly cause: unknown;
  readonly updateLabel?: string;
}

export interface Options {
  /** A complete element context. Add overrides to Element.liveContext. */
  readonly elementContext?: Context.Context<Element.Services>;
  readonly onFault?: (fault: RuntimeFault) => void;
}

export class MountError extends Error {
  readonly _tag = "MountError";
  readonly phase: "handle" | "view";

  constructor(phase: "handle" | "view", cause: unknown) {
    super(`Streamable could not initialize the ${phase} phase`, { cause });
    this.name = "MountError";
    this.phase = phase;
  }
}

export interface Mounted<State> {
  readonly state: Effect.Effect<State>;
  readonly changes: Stream.Stream<State>;
  readonly dispatch: (update: UpdateType<State>) => Effect.Effect<boolean>;
  readonly unmount: Effect.Effect<void>;
}

const fault = (
  phase: RuntimePhase,
  cause: unknown,
  updateLabel?: string,
): RuntimeFault =>
  updateLabel === undefined
    ? { _tag: "RuntimeFault", phase, cause }
    : { _tag: "RuntimeFault", phase, cause, updateLabel };

const reporter =
  (options: Options) =>
  (runtimeFault: RuntimeFault): void => {
    try {
      if (options.onFault !== undefined) {
        options.onFault(runtimeFault);
      } else {
        console.error("Streamable runtime fault", runtimeFault);
      }
    } catch (reporterCause) {
      console.error(
        "Streamable fault reporter failed",
        reporterCause,
        runtimeFault,
      );
    }
  };

const initializeView = <A, E, R>(
  view: Effect.Effect<A, E, R>,
): Effect.Effect<A, MountError, R> =>
  view.pipe(
    Effect.mapError((error) => new MountError("view", error)),
    Effect.catchDefect((defect) => Effect.fail(new MountError("view", defect))),
  );

const updateView = <A, E, R>(
  view: Effect.Effect<A, E, R>,
  updateLabel: string | undefined,
): Effect.Effect<A, RuntimeFault, R> =>
  view.pipe(
    Effect.mapError((error) => fault("view", error, updateLabel)),
    Effect.catchDefect((defect) =>
      Effect.fail(fault("view", defect, updateLabel)),
    ),
  );

export const mount = <State, ViewError, ViewRequirements, HandleRequirements>(
  host: globalThis.Element,
  component: Component<State, ViewError, ViewRequirements, HandleRequirements>,
  options: Options = {},
): Effect.Effect<
  Mounted<State>,
  MountError,
  HandleRequirements | Exclude<ViewRequirements, Element.Services>
> =>
  Effect.gen(function* () {
    const elementContext = options.elementContext ?? Element.liveContext;
    const eventBus = yield* PubSub.unbounded<DomEvent>();
    const updateQueue = yield* Queue.unbounded<UpdateType<State>>();
    const stateBus = yield* PubSub.unbounded<State>({ replay: 1 });
    const stateRef = yield* Ref.make(component.initial);
    const scope = yield* Scope.make("parallel");
    const events = new Events(Stream.fromPubSub(eventBus));
    const report = reporter(options);
    let active = true;
    let tree: Renderer.Tree | undefined;

    yield* Scope.addFinalizer(
      scope,
      Effect.gen(function* () {
        active = false;
        yield* Queue.shutdown(updateQueue);
        yield* PubSub.shutdown(eventBus);
        yield* PubSub.shutdown(stateBus);
        const currentTree = tree;
        if (currentTree !== undefined) {
          yield* Effect.sync(() => Renderer.dispose(currentTree));
        }
      }),
    );

    const evaluate = (
      state: State,
    ): Effect.Effect<
      VNode,
      ViewError,
      Exclude<ViewRequirements, Element.Services>
    > =>
      Effect.suspend(() => component.view(state)).pipe(
        Effect.provide(elementContext),
      );

    const initialize = Effect.gen(function* () {
      const handler = yield* Effect.try({
        try: () => component.handle(events, CoreUpdate.maker<State>()),
        catch: (cause) => new MountError("handle", cause),
      });

      const initialView = yield* initializeView(evaluate(component.initial));
      const dispatchEvent: Renderer.Dispatch = (event) =>
        active && PubSub.publishUnsafe(eventBus, event);

      const mountedTree = yield* Effect.try({
        try: () => Renderer.mount(host, initialView, dispatchEvent),
        catch: (cause) => {
          host.replaceChildren();
          return new MountError("view", cause);
        },
      });
      tree = mountedTree;
      yield* PubSub.publish(stateBus, component.initial);

      const applyUpdate = (
        update: UpdateType<State>,
      ): Effect.Effect<
        void,
        RuntimeFault,
        Exclude<ViewRequirements, Element.Services>
      > =>
        Effect.gen(function* () {
          if (!CoreUpdate.isUpdate(update)) {
            return yield* Effect.fail(
              fault(
                "update",
                new TypeError("Handler emitted a non-Update value"),
              ),
            );
          }

          const previous = yield* Ref.get(stateRef);
          const next = yield* Effect.try({
            try: () => update.reduce(previous),
            catch: (cause) => fault("update", cause, update.label),
          });
          if (Object.is(previous, next)) return;

          const nextView = yield* updateView(evaluate(next), update.label);
          yield* Effect.try({
            try: () => Renderer.patch(mountedTree, nextView),
            catch: (cause) => fault("patch", cause, update.label),
          });
          yield* Ref.set(stateRef, next);
          yield* PubSub.publish(stateBus, next);
        });

      const processUpdate = (
        update: UpdateType<State>,
      ): Effect.Effect<
        void,
        never,
        Exclude<ViewRequirements, Element.Services>
      > =>
        applyUpdate(update).pipe(
          Effect.matchEffect({
            onFailure: (runtimeFault) =>
              Effect.gen(function* () {
                yield* Effect.sync(() => report(runtimeFault));
                if (runtimeFault.phase === "patch") {
                  yield* Queue.shutdown(updateQueue);
                }
              }),
            onSuccess: () => Effect.void,
          }),
        );

      const updateProgram = Stream.fromQueue(updateQueue).pipe(
        Stream.runForEach(processUpdate),
      );
      yield* Effect.forkIn(updateProgram, scope, { startImmediately: true });

      const handlerProgram = handler.pipe(
        Stream.runForEach((update) => Queue.offer(updateQueue, update)),
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.sync(() => report(fault("handle", cause))),
        ),
      );
      yield* Effect.forkIn(handlerProgram, scope, { startImmediately: true });

      // Let the queue consumers subscribe before mount returns to the caller.
      yield* Effect.yieldNow;

      return {
        state: Ref.get(stateRef),
        changes: Stream.fromPubSub(stateBus),
        dispatch: (update: UpdateType<State>) =>
          Queue.offer(updateQueue, update),
        unmount: Scope.close(scope, Exit.void),
      } satisfies Mounted<State>;
    });

    return yield* initialize.pipe(
      Effect.matchEffect({
        onFailure: (error) =>
          Scope.close(scope, Exit.fail(error)).pipe(
            Effect.andThen(Effect.fail(error)),
          ),
        onSuccess: Effect.succeed,
      }),
    );
  });

export const mountScoped = <
  State,
  ViewError,
  ViewRequirements,
  HandleRequirements,
>(
  host: globalThis.Element,
  component: Component<State, ViewError, ViewRequirements, HandleRequirements>,
  options: Options = {},
): Effect.Effect<
  Mounted<State>,
  MountError,
  HandleRequirements | Exclude<ViewRequirements, Element.Services> | Scope.Scope
> =>
  Effect.acquireRelease(
    mount(host, component, options),
    (mounted) => mounted.unmount,
  );

export const run = <State, ViewError, ViewRequirements, HandleRequirements>(
  host: globalThis.Element,
  component: Component<State, ViewError, ViewRequirements, HandleRequirements>,
  options: Options = {},
): Effect.Effect<
  never,
  MountError,
  HandleRequirements | Exclude<ViewRequirements, Element.Services>
> =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* mountScoped(host, component, options);
      return yield* Effect.never;
    }),
  );

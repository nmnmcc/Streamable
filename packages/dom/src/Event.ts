import { Stream } from "effect";

const TargetTypeId = Symbol.for("streamable/EventTarget");

export type Name = keyof GlobalEventHandlersEventMap & string;

export interface Target<
  in out ElementType extends globalThis.Element = HTMLElement,
> {
  readonly id: string;
  readonly [TargetTypeId]: (element: ElementType) => ElementType;
}

export type TargetLike<ElementType extends globalThis.Element = HTMLElement> =
  string | Target<ElementType>;

export interface Options {
  readonly once?: boolean;
  readonly capture?: boolean;
  readonly passive?: boolean;
  readonly preventDefault?: boolean;
  readonly stopPropagation?: boolean;
}

export type Binding = true | Options;

export type Bindings = Readonly<Partial<{ [EventName in Name]: Binding }>>;

export interface DomEvent<
  EventName extends Name = Name,
  CurrentTarget extends globalThis.Element = globalThis.Element,
> {
  readonly source: string;
  readonly type: EventName;
  readonly nativeEvent: GlobalEventHandlersEventMap[EventName];
  readonly target: globalThis.EventTarget | null;
  readonly currentTarget: CurrentTarget;
  readonly timeStamp: number;
  readonly value: CurrentTarget extends
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    ? string
    : undefined;
  readonly checked: CurrentTarget extends HTMLInputElement
    ? boolean
    : undefined;
}

export const target = <ElementType extends globalThis.Element = HTMLElement>(
  id: string,
): Target<ElementType> => {
  if (id.trim().length === 0) {
    throw new TypeError("Event.target requires a non-empty id");
  }
  return Object.freeze({
    id,
    [TargetTypeId]: (element: ElementType) => element,
  });
};

export const idOf = (value: TargetLike<globalThis.Element>): string =>
  typeof value === "string" ? value : value.id;

export class Events {
  readonly all: Stream.Stream<DomEvent>;

  constructor(all: Stream.Stream<DomEvent>) {
    this.all = all;
  }

  private select<
    ElementType extends globalThis.Element,
    EventName extends Name,
  >(
    source: TargetLike<ElementType>,
    type: EventName,
  ): Stream.Stream<DomEvent<EventName, ElementType>> {
    const sourceId = typeof source === "string" ? source : source.id;
    return this.all.pipe(
      Stream.filter(
        (event) => event.source === sourceId && event.type === type,
      ),
      // The target token and Element props establish this correlation at creation.
      Stream.map(
        (event) => event as unknown as DomEvent<EventName, ElementType>,
      ),
    );
  }

  on<ElementType extends globalThis.Element, EventName extends Name>(
    source: Target<ElementType>,
    type: EventName,
  ): Stream.Stream<DomEvent<EventName, ElementType>>;
  on<EventName extends Name>(
    source: string,
    type: EventName,
  ): Stream.Stream<DomEvent<EventName, HTMLElement>>;
  on<ElementType extends globalThis.Element, EventName extends Name>(
    source: TargetLike<ElementType>,
    type: EventName,
  ): Stream.Stream<DomEvent<EventName, ElementType>> {
    return this.select(source, type);
  }

  click<ElementType extends globalThis.Element>(
    source: Target<ElementType>,
  ): Stream.Stream<DomEvent<"click", ElementType>>;
  click(source: string): Stream.Stream<DomEvent<"click", HTMLElement>>;
  click<ElementType extends globalThis.Element>(
    source: TargetLike<ElementType>,
  ): Stream.Stream<DomEvent<"click", ElementType>> {
    return this.select(source, "click");
  }

  input<ElementType extends globalThis.Element>(
    source: Target<ElementType>,
  ): Stream.Stream<DomEvent<"input", ElementType>>;
  input(source: string): Stream.Stream<DomEvent<"input", HTMLElement>>;
  input<ElementType extends globalThis.Element>(
    source: TargetLike<ElementType>,
  ): Stream.Stream<DomEvent<"input", ElementType>> {
    return this.select(source, "input");
  }
}

export const unsafeDomEvent = (
  source: TargetLike<globalThis.Element>,
  type: Name,
  nativeEvent: globalThis.Event,
  currentTarget: globalThis.Element,
): DomEvent => {
  const snapshot = {
    source: idOf(source),
    type,
    nativeEvent,
    target: nativeEvent.target,
    currentTarget,
    timeStamp: nativeEvent.timeStamp,
    value:
      "value" in currentTarget && typeof currentTarget.value === "string"
        ? currentTarget.value
        : undefined,
    checked:
      "checked" in currentTarget && typeof currentTarget.checked === "boolean"
        ? currentTarget.checked
        : undefined,
  };
  // addEventListener and the typed target prove the two generic correlations.
  return snapshot as DomEvent;
};

import { Context, Effect, Layer } from "effect";
import type { Binding, Bindings, TargetLike } from "./Event.js";
import type {
  AttributeValue,
  ElementVNode,
  Key,
  Style,
  TextVNode,
  VNode,
} from "./VNode.js";

export type View<Requirements = never> = Effect.Effect<
  VNode,
  never,
  Requirements
>;

export type Child =
  | View<unknown>
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | ReadonlyArray<Child>;

export type ChildRequirements<Content> =
  Content extends View<infer Requirements>
    ? Requirements
    : Content extends ReadonlyArray<infer Item>
      ? ChildRequirements<Item>
      : never;

type DataAttributes = Readonly<Record<string, AttributeValue>>;

interface VisualProps<Content extends Child> {
  readonly key?: Key;
  readonly content?: Content;
  readonly id?: string;
  readonly class?: string;
  readonly className?: string;
  readonly title?: string;
  readonly role?: string;
  readonly hidden?: boolean;
  readonly tabIndex?: number;
  readonly lang?: string;
  readonly dir?: "ltr" | "rtl" | "auto";
  readonly draggable?: boolean;
  readonly style?: Style;
  readonly attrs?: DataAttributes;
  readonly data?: DataAttributes;
  readonly aria?: DataAttributes;
}

type EventProps<ElementType extends globalThis.Element> =
  | {
      readonly _id?: TargetLike<ElementType>;
      readonly event?: undefined;
    }
  | {
      readonly _id: TargetLike<ElementType>;
      readonly event: Bindings;
    };

export type CommonProps<
  ElementType extends globalThis.Element = HTMLElement,
  Content extends Child = never,
> = VisualProps<Content> & EventProps<ElementType>;

type VoidProps<ElementType extends globalThis.Element> = Omit<
  VisualProps<never>,
  "content"
> &
  EventProps<ElementType>;

interface ButtonFields {
  readonly type?: "button" | "submit" | "reset";
  readonly name?: string;
  readonly value?: string;
  readonly disabled?: boolean;
}

interface InputFields {
  readonly type?: string;
  readonly name?: string;
  readonly value?: string | number;
  readonly checked?: boolean;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly autocomplete?: string;
  readonly min?: string | number;
  readonly max?: string | number;
  readonly step?: string | number;
}

interface AnchorFields {
  readonly href?: string;
  readonly target?: string;
  readonly rel?: string;
  readonly download?: string | boolean;
}

interface FormFields {
  readonly action?: string;
  readonly method?: "get" | "post" | "dialog";
  readonly noValidate?: boolean;
}

interface LabelFields {
  readonly for?: string;
}

interface TextareaFields {
  readonly name?: string;
  readonly value?: string;
  readonly disabled?: boolean;
  readonly readOnly?: boolean;
  readonly required?: boolean;
  readonly placeholder?: string;
  readonly rows?: number;
  readonly cols?: number;
}

interface SelectFields {
  readonly name?: string;
  readonly value?: string;
  readonly disabled?: boolean;
  readonly required?: boolean;
  readonly multiple?: boolean;
}

interface OptionFields {
  readonly value?: string;
  readonly disabled?: boolean;
  readonly selected?: boolean;
}

interface ImageFields {
  readonly src: string;
  readonly alt: string;
  readonly width?: number;
  readonly height?: number;
  readonly loading?: "eager" | "lazy";
}

export type ButtonProps<Content extends Child = never> = CommonProps<
  HTMLButtonElement,
  Content
> &
  ButtonFields;
export type InputProps = VoidProps<HTMLInputElement> & InputFields;
export type AnchorProps<Content extends Child = never> = CommonProps<
  HTMLAnchorElement,
  Content
> &
  AnchorFields;
export type FormProps<Content extends Child = never> = CommonProps<
  HTMLFormElement,
  Content
> &
  FormFields;
export type LabelProps<Content extends Child = never> = CommonProps<
  HTMLLabelElement,
  Content
> &
  LabelFields;
export type TextareaProps<Content extends Child = never> = CommonProps<
  HTMLTextAreaElement,
  Content
> &
  TextareaFields;
export type SelectProps<Content extends Child = never> = CommonProps<
  HTMLSelectElement,
  Content
> &
  SelectFields;
export type OptionProps<Content extends Child = never> = CommonProps<
  HTMLOptionElement,
  Content
> &
  OptionFields;
export type ImageProps = VoidProps<HTMLImageElement> & ImageFields;

type ElementProps<
  ElementType extends globalThis.Element,
  Fields extends object,
  IsVoid extends boolean,
  Content extends Child,
> = (IsVoid extends true
  ? VoidProps<ElementType>
  : CommonProps<ElementType, Content>) &
  Fields;

export interface Implementation<
  ElementType extends globalThis.Element,
  Fields extends object,
  IsVoid extends boolean,
> {
  <Content extends Child = never>(
    props: ElementProps<ElementType, Fields, IsVoid, Content>,
  ): View<ChildRequirements<Content>>;
}

export interface Tag<
  Identifier,
  ElementType extends globalThis.Element,
  Fields extends object = object,
  IsVoid extends boolean = false,
> extends Context.Service<
  Identifier,
  Implementation<ElementType, Fields, IsVoid>
> {
  <Content extends Child = never>(
    props: ElementProps<ElementType, Fields, IsVoid, Content>,
  ): View<Identifier | ChildRequirements<Content>>;
  readonly tagName: string;
}

const reserved = new Set([
  "key",
  "content",
  "_id",
  "event",
  "style",
  "attrs",
  "data",
  "aria",
]);

const normalizeBinding = (binding: Binding): Exclude<Binding, true> => {
  const options = binding === true ? {} : binding;
  if (options.passive === true && options.preventDefault === true) {
    throw new TypeError("An event cannot be passive and preventDefault");
  }
  return Object.freeze({ ...options });
};

const normalizeEvents = (events: Bindings | undefined): Bindings => {
  if (events === undefined) return Object.freeze({});

  const normalized: Partial<
    Record<keyof GlobalEventHandlersEventMap & string, Binding>
  > = {};
  for (const [name, binding] of Object.entries(events)) {
    if (binding !== undefined) {
      normalized[name as keyof GlobalEventHandlersEventMap & string] =
        normalizeBinding(binding);
    }
  }
  return Object.freeze(normalized);
};

const addPrefixed = (
  output: Record<string, unknown>,
  prefix: string,
  values: DataAttributes | undefined,
): void => {
  if (values === undefined) return;
  for (const [name, value] of Object.entries(values)) {
    output[`${prefix}-${name}`] = value;
  }
};

const text = (value: string): TextVNode =>
  Object.freeze({ _tag: "Text", key: null, value });

const resolveChildUnsafe = (
  child: Child,
): Effect.Effect<ReadonlyArray<VNode>, never, unknown> => {
  if (child === null || child === undefined || typeof child === "boolean") {
    return Effect.succeed([]);
  }
  if (Array.isArray(child)) {
    return Effect.map(Effect.all(child.map(resolveChildUnsafe)), (nested) =>
      nested.flat(),
    );
  }
  if (
    typeof child === "string" ||
    typeof child === "number" ||
    typeof child === "bigint"
  ) {
    return Effect.succeed([text(String(child))]);
  }
  if (Effect.isEffect(child)) {
    return Effect.map(child, (node) => [node]);
  }
  return Effect.die(new TypeError("Element content contains an invalid child"));
};

const resolveChild = <Content extends Child>(
  child: Content,
): Effect.Effect<ReadonlyArray<VNode>, never, ChildRequirements<Content>> =>
  // The recursive walk preserves exactly the union of every nested View's
  // requirements. TypeScript cannot reduce that recursive conditional itself.
  resolveChildUnsafe(child) as Effect.Effect<
    ReadonlyArray<VNode>,
    never,
    ChildRequirements<Content>
  >;

const makeElement = <
  ElementType extends globalThis.Element,
  Fields extends object,
  IsVoid extends boolean,
  Content extends Child,
>(
  tag: string,
  props: ElementProps<ElementType, Fields, IsVoid, Content>,
): View<ChildRequirements<Content>> =>
  Effect.map(
    resolveChild("content" in props ? props.content : undefined),
    (children): ElementVNode => {
      if (props.event !== undefined && props._id === undefined) {
        throw new TypeError(
          `Element.${tag} requires _id when event is declared`,
        );
      }

      const properties: Record<string, unknown> = {};
      for (const [name, value] of Object.entries(props)) {
        if (!reserved.has(name)) {
          if (
            name.startsWith("on") ||
            name === "innerHTML" ||
            name === "outerHTML"
          ) {
            throw new TypeError(
              `Unsafe DOM property is not supported: ${name}`,
            );
          }
          properties[
            name === "class" ? "className" : name === "for" ? "htmlFor" : name
          ] = value;
        }
      }
      if (props.attrs !== undefined) {
        for (const [name, value] of Object.entries(props.attrs)) {
          if (name.toLowerCase().startsWith("on")) {
            throw new TypeError(`Event attributes are not supported: ${name}`);
          }
          properties[name] = value;
        }
      }
      addPrefixed(properties, "data", props.data);
      addPrefixed(properties, "aria", props.aria);

      return Object.freeze({
        _tag: "Element",
        tag,
        key: props.key ?? null,
        source:
          props._id === undefined
            ? null
            : (props._id as TargetLike<globalThis.Element>),
        events: normalizeEvents(props.event),
        properties: Object.freeze(properties),
        style: Object.freeze({ ...(props.style ?? {}) }),
        children: Object.freeze(children),
      });
    },
  );

const implementation =
  <
    ElementType extends globalThis.Element,
    Fields extends object,
    IsVoid extends boolean,
  >(
    tag: string,
  ): Implementation<ElementType, Fields, IsVoid> =>
  <Content extends Child>(
    props: ElementProps<ElementType, Fields, IsVoid, Content>,
  ) =>
    makeElement(tag, props);

const service = <
  Identifier,
  ElementType extends globalThis.Element,
  Fields extends object = object,
  IsVoid extends boolean = false,
>(
  key: string,
  tagName: string,
): Tag<Identifier, ElementType, Fields, IsVoid> => {
  const contextService = Context.Service<
    Identifier,
    Implementation<ElementType, Fields, IsVoid>
  >(key);
  Object.defineProperty(contextService, "tagName", { value: tagName });

  // Context.Service is a function object. The proxy adds the element-call
  // signature while forwarding its Context key identity and Effect protocol.
  return new Proxy(contextService, {
    apply: (_target, _thisArg, args) => {
      const props = args[0] as ElementProps<ElementType, Fields, IsVoid, never>;
      return contextService.use((make) => make(props));
    },
  }) as Tag<Identifier, ElementType, Fields, IsVoid>;
};

export interface Div {
  readonly _Div: unique symbol;
}
export interface P {
  readonly _P: unique symbol;
}
export interface Span {
  readonly _Span: unique symbol;
}
export interface Main {
  readonly _Main: unique symbol;
}
export interface Section {
  readonly _Section: unique symbol;
}
export interface Header {
  readonly _Header: unique symbol;
}
export interface Footer {
  readonly _Footer: unique symbol;
}
export interface Nav {
  readonly _Nav: unique symbol;
}
export interface H1 {
  readonly _H1: unique symbol;
}
export interface H2 {
  readonly _H2: unique symbol;
}
export interface H3 {
  readonly _H3: unique symbol;
}
export interface Button {
  readonly _Button: unique symbol;
}
export interface Input {
  readonly _Input: unique symbol;
}
export interface A {
  readonly _A: unique symbol;
}
export interface Form {
  readonly _Form: unique symbol;
}
export interface Label {
  readonly _Label: unique symbol;
}
export interface Textarea {
  readonly _Textarea: unique symbol;
}
export interface Select {
  readonly _Select: unique symbol;
}
export interface Option {
  readonly _Option: unique symbol;
}
export interface Img {
  readonly _Img: unique symbol;
}
export interface Ul {
  readonly _Ul: unique symbol;
}
export interface Ol {
  readonly _Ol: unique symbol;
}
export interface Li {
  readonly _Li: unique symbol;
}

export const Div = service<Div, HTMLDivElement>(
  "@streamable/dom/Element/Div",
  "div",
);
export const P = service<P, HTMLParagraphElement>(
  "@streamable/dom/Element/P",
  "p",
);
export const Span = service<Span, HTMLSpanElement>(
  "@streamable/dom/Element/Span",
  "span",
);
export const Main = service<Main, HTMLElement>(
  "@streamable/dom/Element/Main",
  "main",
);
export const Section = service<Section, HTMLElement>(
  "@streamable/dom/Element/Section",
  "section",
);
export const Header = service<Header, HTMLElement>(
  "@streamable/dom/Element/Header",
  "header",
);
export const Footer = service<Footer, HTMLElement>(
  "@streamable/dom/Element/Footer",
  "footer",
);
export const Nav = service<Nav, HTMLElement>(
  "@streamable/dom/Element/Nav",
  "nav",
);
export const H1 = service<H1, HTMLHeadingElement>(
  "@streamable/dom/Element/H1",
  "h1",
);
export const H2 = service<H2, HTMLHeadingElement>(
  "@streamable/dom/Element/H2",
  "h2",
);
export const H3 = service<H3, HTMLHeadingElement>(
  "@streamable/dom/Element/H3",
  "h3",
);
export const Button = service<Button, HTMLButtonElement, ButtonFields>(
  "@streamable/dom/Element/Button",
  "button",
);
export const Input = service<Input, HTMLInputElement, InputFields, true>(
  "@streamable/dom/Element/Input",
  "input",
);
export const A = service<A, HTMLAnchorElement, AnchorFields>(
  "@streamable/dom/Element/A",
  "a",
);
export const Form = service<Form, HTMLFormElement, FormFields>(
  "@streamable/dom/Element/Form",
  "form",
);
export const Label = service<Label, HTMLLabelElement, LabelFields>(
  "@streamable/dom/Element/Label",
  "label",
);
export const Textarea = service<Textarea, HTMLTextAreaElement, TextareaFields>(
  "@streamable/dom/Element/Textarea",
  "textarea",
);
export const Select = service<Select, HTMLSelectElement, SelectFields>(
  "@streamable/dom/Element/Select",
  "select",
);
export const Option = service<Option, HTMLOptionElement, OptionFields>(
  "@streamable/dom/Element/Option",
  "option",
);
export const Img = service<Img, HTMLImageElement, ImageFields, true>(
  "@streamable/dom/Element/Img",
  "img",
);
export const Ul = service<Ul, HTMLUListElement>(
  "@streamable/dom/Element/Ul",
  "ul",
);
export const Ol = service<Ol, HTMLOListElement>(
  "@streamable/dom/Element/Ol",
  "ol",
);
export const Li = service<Li, HTMLLIElement>(
  "@streamable/dom/Element/Li",
  "li",
);

export type Services =
  | Div
  | P
  | Span
  | Main
  | Section
  | Header
  | Footer
  | Nav
  | H1
  | H2
  | H3
  | Button
  | Input
  | A
  | Form
  | Label
  | Textarea
  | Select
  | Option
  | Img
  | Ul
  | Ol
  | Li;

const liveContextPart = Context.make(
  Div,
  implementation<HTMLDivElement, object, false>("div"),
).pipe(
  Context.add(P, implementation<HTMLParagraphElement, object, false>("p")),
  Context.add(Span, implementation<HTMLSpanElement, object, false>("span")),
  Context.add(Main, implementation<HTMLElement, object, false>("main")),
  Context.add(Section, implementation<HTMLElement, object, false>("section")),
  Context.add(Header, implementation<HTMLElement, object, false>("header")),
  Context.add(Footer, implementation<HTMLElement, object, false>("footer")),
  Context.add(Nav, implementation<HTMLElement, object, false>("nav")),
  Context.add(H1, implementation<HTMLHeadingElement, object, false>("h1")),
  Context.add(H2, implementation<HTMLHeadingElement, object, false>("h2")),
  Context.add(H3, implementation<HTMLHeadingElement, object, false>("h3")),
  Context.add(
    Button,
    implementation<HTMLButtonElement, ButtonFields, false>("button"),
  ),
  Context.add(
    Input,
    implementation<HTMLInputElement, InputFields, true>("input"),
  ),
  Context.add(A, implementation<HTMLAnchorElement, AnchorFields, false>("a")),
  Context.add(Form, implementation<HTMLFormElement, FormFields, false>("form")),
);

export const liveContext: Context.Context<Services> = liveContextPart.pipe(
  Context.add(
    Label,
    implementation<HTMLLabelElement, LabelFields, false>("label"),
  ),
  Context.add(
    Textarea,
    implementation<HTMLTextAreaElement, TextareaFields, false>("textarea"),
  ),
  Context.add(
    Select,
    implementation<HTMLSelectElement, SelectFields, false>("select"),
  ),
  Context.add(
    Option,
    implementation<HTMLOptionElement, OptionFields, false>("option"),
  ),
  Context.add(Img, implementation<HTMLImageElement, ImageFields, true>("img")),
  Context.add(Ul, implementation<HTMLUListElement, object, false>("ul")),
  Context.add(Ol, implementation<HTMLOListElement, object, false>("ol")),
  Context.add(Li, implementation<HTMLLIElement, object, false>("li")),
);

export const live: Layer.Layer<Services> = Layer.succeedContext(liveContext);

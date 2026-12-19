// @vitest-environment happy-dom
import { afterEach, expect, test } from "vitest";
import { escapeRestoresMaximized, maximizedWidgetId } from "./maximize.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

const esc = (target: Element = document.body, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent("keydown", { key: "Escape", cancelable: true, ...init });
  Object.defineProperty(e, "target", { value: target });
  return e;
};

const add = (html: string) => {
  document.body.insertAdjacentHTML("beforeend", html);
  return document.body.lastElementChild!;
};

test("maximizedWidgetId: only an existing widget, never in edit mode", () => {
  const widgets = [{ id: "a" }, { id: "b" }];
  expect(maximizedWidgetId({ id: "a", top: 0 }, false, widgets)).toBe("a");
  expect(maximizedWidgetId({ id: "a", top: 0 }, true, widgets)).toBeNull();
  expect(maximizedWidgetId({ id: "gone", top: 0 }, false, widgets)).toBeNull();
  expect(maximizedWidgetId(null, false, widgets)).toBeNull();
});

test("a plain Esc restores", () => {
  expect(escapeRestoresMaximized(esc(), document)).toBe(true);
});

test("other keys and handled Escs don't", () => {
  expect(escapeRestoresMaximized(esc(document.body, { key: "Enter" }), document)).toBe(false);
  const handled = esc();
  handled.preventDefault();
  expect(escapeRestoresMaximized(handled, document)).toBe(false);
});

test("an Esc in a field belongs to the field", () => {
  for (const html of ["<input>", "<textarea></textarea>", "<select></select>"]) {
    expect(escapeRestoresMaximized(esc(add(html)), document)).toBe(false);
  }
  const editable = add('<div contenteditable="true"></div>') as HTMLElement;
  // happy-dom doesn't derive isContentEditable from the attribute.
  Object.defineProperty(editable, "isContentEditable", { value: true });
  expect(escapeRestoresMaximized(esc(editable), document)).toBe(false);
});

test("an open dialog, menu or dropdown takes the Esc", () => {
  for (const role of ["dialog", "menu", "listbox"]) {
    const overlay = add(`<div role="${role}"></div>`);
    expect(escapeRestoresMaximized(esc(), document)).toBe(false);
    overlay.remove();
  }
});

test("a closed dropdown kept mounted doesn't", () => {
  add('<div role="listbox" style="display: none"></div>');
  add('<div style="visibility: hidden"><div><div role="listbox"></div></div></div>');
  expect(escapeRestoresMaximized(esc(), document)).toBe(true);
});

test("without checkVisibility (older browsers) it still decides, never throws", () => {
  const proto = Element.prototype as Partial<Element>;
  const original = proto.checkVisibility;
  delete proto.checkVisibility;
  try {
    add('<div style="visibility: hidden"><div role="listbox"></div></div>');
    expect(escapeRestoresMaximized(esc(), document)).toBe(true);
    add('<div role="menu"></div>');
    expect(escapeRestoresMaximized(esc(), document)).toBe(false);
  } finally {
    proto.checkVisibility = original;
  }
});

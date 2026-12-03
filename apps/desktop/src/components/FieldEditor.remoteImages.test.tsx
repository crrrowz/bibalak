import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FieldEditor } from "./FieldEditor";
import { setLocale } from "@/lib/i18n";

vi.mock("@/lib/ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ipc")>();
  return {
    ...actual,
    isTauri: () => true,
  };
});

beforeAll(() => {
  document.elementFromPoint = () => null;
  Element.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => ({
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    width: 0,
    height: 0,
    x: 0,
    y: 0,
    toJSON: () => {},
  });
});

describe("FieldEditor remote image blocking (SRI-EDIT)", () => {
  beforeEach(() => {
    setLocale("en");
  });

  it("never puts a remote https src into the live DOM when blocked and shows host placeholder while preserving stored URL on edit", async () => {
    const html = '<p>Word <img src="https://tracker.example.com/pixel.png" alt="pic"></p>';
    let latestHtml = html;
    const onChange = vi.fn((next: string) => {
      latestHtml = next;
    });

    const { container } = render(<FieldEditor value={html} onChange={onChange} />);

    await waitFor(() => {
      expect(container.querySelector('[data-remote-img-blocked="true"]')).not.toBeNull();
    });
    expect(container.querySelector('img[src*="tracker.example.com"]')).toBeNull();
    expect(container.textContent).toContain("tracker.example.com");
    expect(onChange).not.toHaveBeenCalled();

    const user = userEvent.setup();
    const textbox = container.querySelector('[contenteditable="true"]') as HTMLElement;
    await user.click(textbox);
    await user.type(textbox, "!");

    expect(onChange).toHaveBeenCalled();
    expect(latestHtml).toContain("https://tracker.example.com/pixel.png");
  });

  it("loads https images when allowRemoteImages is true, but never loads plain http:// images", async () => {
    const html =
      '<p><img src="https://cdn.example.com/ok.png"> <img src="http://insecure.example.com/bad.png"></p>';
    const { container, rerender } = render(
      <FieldEditor value={html} onChange={vi.fn()} allowRemoteImages={false} />,
    );

    await waitFor(() => {
      expect(container.querySelectorAll('[data-remote-img-blocked="true"]')).toHaveLength(2);
    });
    expect(container.querySelectorAll("img")).toHaveLength(0);

    rerender(<FieldEditor value={html} onChange={vi.fn()} allowRemoteImages />);
    await waitFor(() => {
      expect(container.querySelector('img[src="https://cdn.example.com/ok.png"]')).not.toBeNull();
    });
    expect(container.querySelector('img[src*="insecure.example.com"]')).toBeNull();
    expect(container.querySelectorAll('[data-remote-img-blocked="true"]')).toHaveLength(1);
    expect(container.textContent).toContain("insecure.example.com");
  });

  it("keeps bibalak-media:, data:, and blob: images working when remote images are blocked", async () => {
    const html =
      '<p><img src="local.png"> <img src="data:image/png;base64,AAAA"> <img src="blob:https://local/123"></p>';
    const { container } = render(
      <FieldEditor value={html} onChange={vi.fn()} allowRemoteImages={false} />,
    );

    await waitFor(() => {
      expect(container.querySelectorAll("img")).toHaveLength(3);
    });
    expect(container.querySelector('[data-remote-img-blocked="true"]')).toBeNull();
  });

  it("shows neutral host placeholder instead of remote img in pure image MediaOnlyFieldSurface", async () => {
    const html = '<img src="https://media.example.org/photo.jpg" alt="photo">';
    const onChange = vi.fn();
    const { container } = render(
      <FieldEditor
        value={html}
        onChange={onChange}
        options={{ direction: "auto", font: "", size: 0, description: "", kind: "image" }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Blocked image (media.example.org)")).toBeInTheDocument();
    });
    expect(container.querySelector('img[src*="media.example.org"]')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});

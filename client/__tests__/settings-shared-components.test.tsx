import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { EditableSection, ReadOnlyField } from "@/components/settings/shared/editable-section";
import { SavedPill, SegmentedControl, useSavedFlash } from "@/components/settings/shared/settings-controls";
import { discardAllUnsavedEdits, hasUnsavedEdits } from "@/lib/hooks/use-unsaved-edit";

function TaglineSection({ onSave }: { onSave: (value: string) => void }) {
  const [saved, setSaved] = useState("");
  const [draft, setDraft] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  return (
    <EditableSection
      title="Receipt text"
      isEditing={isEditing}
      isDirty={draft !== saved}
      onEdit={() => setIsEditing(true)}
      onCancel={() => {
        setDraft(saved);
        setIsEditing(false);
      }}
      onSave={() => {
        setSaved(draft);
        onSave(draft);
        setIsEditing(false);
      }}
      view={<ReadOnlyField label="Tagline" value={saved} />}
      form={<input aria-label="Tagline" value={draft} onChange={(e) => setDraft(e.target.value)} />}
    />
  );
}

describe("EditableSection", () => {
  afterEach(() => discardAllUnsavedEdits());

  it("is read-only until Edit, then saves through Cancel / Save changes", () => {
    const onSave = vi.fn();
    render(<TaglineSection onSave={onSave} />);

    expect(screen.getByText("Not set")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /edit/i }));
    expect((screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Tagline"), { target: { value: "Your health, our care" } });
    expect(hasUnsavedEdits()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(onSave).toHaveBeenCalledWith("Your health, our care");
    expect(screen.getByText("Your health, our care")).toBeTruthy();
    expect(hasUnsavedEdits()).toBe(false);
  });

  it("Cancel throws the draft away and leaves nothing unsaved", () => {
    const onSave = vi.fn();
    render(<TaglineSection onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: /edit/i }));
    fireEvent.change(screen.getByLabelText("Tagline"), { target: { value: "draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText("Not set")).toBeTruthy();
    expect(hasUnsavedEdits()).toBe(false);
  });
});

describe("SegmentedControl", () => {
  it("marks exactly one option as selected and reports the picked value", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="Logo position"
        value="above"
        onChange={onChange}
        options={[
          { value: "above", label: "Above name" },
          { value: "beside", label: "Beside name" },
        ]}
      />,
    );
    expect(screen.getByRole("radio", { name: "Above name" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "Beside name" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("radio", { name: "Beside name" }));
    expect(onChange).toHaveBeenCalledWith("beside");
  });
});

function FlashHarness() {
  const { showSaved, flashSaved } = useSavedFlash();
  return (
    <>
      <button onClick={flashSaved}>save</button>
      <SavedPill show={showSaved} />
    </>
  );
}

describe("useSavedFlash", () => {
  afterEach(() => vi.useRealTimers());

  it("shows the Saved pill for about two seconds", () => {
    vi.useFakeTimers();
    render(<FlashHarness />);
    fireEvent.click(screen.getByText("save"));
    expect(screen.getByRole("status").textContent).toBe("Saved");
    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(screen.getByRole("status")).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole("status")).toBeNull();
  });
});

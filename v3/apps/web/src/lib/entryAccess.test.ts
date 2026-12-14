import { describe, expect, it } from "vitest";
import {
  ENTRY_CODE_MASK,
  extractEntryCode,
  extractEntryCodes,
  redactEntryCodes,
  resolveEntryAccess,
} from "@/lib/entryAccess";

describe("extractEntryCode", () => {
  it.each([
    ["Lockbox code 4821", "4821"],
    ["Use smart lock code 2468 for tests. Call admin before changing the thermostat.", "2468"],
    ["Test lockbox 0000 (isolated pilot).", "0000"],
    ["Blue lockbox on porch rail. Code: 1492", "1492"],
    ["Lockbox on the left of the door. 4-digit code is 7391.", "7391"],
    ["The code for the lockbox is 5521", "5521"],
    ["Garage keypad 2580, then press enter", "2580"],
    ["Front door code - 1234#", "1234#"],
    ["Gate #4455", "4455"],
    ["gate code: #4455*", "4455*"],
    ["Side entry. PIN = 90210", "90210"],
    ["Combo 314", "314"],
    ["Passcode is 12345678", "12345678"],
    ["Key in lock box no. 7788", "7788"],
    ["Enter via #6612 on the keypad", "6612"],
    ["Smart lock code A1B2C3", "A1B2C3"],
    ["Door 2nd on the left, code 3344", "3344"],
    ["Unit #204. Lockbox code 5150.", "5150"],
    ["Zip code 33837. Door code 8080.", "8080"],
    ["Door code 1234, alarm code 9999", "1234"],
    ["Lockbox code 4821\nLockbox code 4821 (same box, back gate)", "4821"],
  ])("finds the code in %j", (text, expected) => {
    expect(extractEntryCode(text)).toBe(expected);
  });

  it.each([
    ["Blue lockbox on porch rail. Confirm key is returned before leaving the property."],
    ["Garage keypad opens side-entry route. Verify pool door alarm is engaged before checkout."],
    ["Entry through side service door. Do not enter owner closet."],
    ["Door code works after 3pm"],
    ["Door 12B, ring the bell"],
    ["Unit #204"],
    ["Apt #1203, 3rd floor"],
    ["Gate is 100 ft past the mailbox"],
    ["Gateway 1234 Main St"],
    ["Call the office for the code: 407-555-0188"],
    ["Code 123-456"],
    ["Code 1234 5678"],
    ["Lockbox opens at 7:30"],
    ["Zip code 33837"],
    ["Alarm code 4321"],
    ["Code 12"],
    ["Code 123456789"],
    [""],
    ["   "],
  ])("does not guess a code in %j", (text) => {
    expect(extractEntryCode(text)).toBeNull();
  });

  it("returns null for missing input", () => {
    expect(extractEntryCode(undefined)).toBeNull();
    expect(extractEntryCode(null)).toBeNull();
  });

  it("returns null when two different codes make the right one ambiguous", () => {
    const text = "Gate code 1234. Lockbox on the rail, code 5678.";
    expect(extractEntryCodes(text).map((item) => item.code)).toEqual(["1234", "5678"]);
    expect(extractEntryCode(text)).toBeNull();
  });

  it("reports where each code sits in the original text", () => {
    const text = "  Lockbox code 4821, gate #99887";
    for (const { code, index } of extractEntryCodes(text)) {
      expect(text.slice(index, index + code.length)).toBe(code);
    }
  });

  it("gives the same answer when called repeatedly", () => {
    expect(extractEntryCode("Lockbox code 4821")).toBe("4821");
    expect(extractEntryCode("Lockbox code 4821")).toBe("4821");
    expect(extractEntryCode("code 77")).toBeNull();
    expect(extractEntryCode("Lockbox code 4821")).toBe("4821");
  });
});

describe("redactEntryCodes", () => {
  it("masks codes and keeps the directions readable", () => {
    expect(redactEntryCodes("Blue lockbox on porch rail, code 4821. Return the key.")).toBe(
      `Blue lockbox on porch rail, code ${ENTRY_CODE_MASK}. Return the key.`
    );
    expect(redactEntryCodes("Gate code 1234#, door code 5678")).toBe(
      `Gate code ${ENTRY_CODE_MASK}, door code ${ENTRY_CODE_MASK}`
    );
  });

  it("leaves text without a code untouched", () => {
    const text = "  Entry through side service door (Unit #204).\n";
    expect(redactEntryCodes(text)).toBe(text);
  });
});

describe("resolveEntryAccess", () => {
  it("returns null when nothing is on file", () => {
    expect(resolveEntryAccess({})).toBeNull();
    expect(resolveEntryAccess({ entryMethod: "  ", accessInstructions: "" })).toBeNull();
    expect(resolveEntryAccess({ entryMethod: null, accessInstructions: null })).toBeNull();
  });

  it("copies just the code when one can be extracted", () => {
    expect(
      resolveEntryAccess({
        entryMethod: " Smart lock ",
        accessInstructions: " Use smart lock code 2468 for tests. ",
      })
    ).toEqual({
      method: "Smart lock",
      instructions: "Use smart lock code 2468 for tests.",
      code: "2468",
      codes: ["2468"],
      copy: { kind: "code", text: "2468" },
    });
  });

  it("copies the full instructions when there is no reliable code", () => {
    const instructions = "Blue lockbox on porch rail. Confirm key is returned before leaving.";
    expect(resolveEntryAccess({ entryMethod: "Lockbox", accessInstructions: instructions })).toEqual({
      method: "Lockbox",
      instructions,
      code: null,
      codes: [],
      copy: { kind: "instructions", text: instructions },
    });
  });

  it("copies the full instructions when several codes are listed", () => {
    const instructions = "Gate code 1234. Lockbox code 5678.";
    const access = resolveEntryAccess({ accessInstructions: instructions });
    expect(access?.code).toBeNull();
    expect(access?.codes).toEqual(["1234", "5678"]);
    expect(access?.copy).toEqual({ kind: "instructions", text: instructions });
    expect(access?.method).toBeNull();
  });

  it("shows the entry method as a chip with nothing to copy when it is all there is", () => {
    expect(resolveEntryAccess({ entryMethod: "Owner app key" })).toEqual({
      method: "Owner app key",
      instructions: null,
      code: null,
      codes: [],
      copy: null,
    });
  });

  it("pulls a code out of the entry method and masks it in the chip label", () => {
    const access = resolveEntryAccess({ entryMethod: "Lockbox 4821", accessInstructions: "On the porch rail." });
    expect(access?.method).toBe(`Lockbox ${ENTRY_CODE_MASK}`);
    expect(access?.code).toBe("4821");
    expect(access?.copy).toEqual({ kind: "code", text: "4821" });
  });
});

import { describe, it, expect } from "vitest";
import { NOT_IN_FILE, formatBirthDate, identityOf } from "./identity";

// TC-020.7 (SR-017 AC 12, RISK-003, RISK-002): the values of the identity panel, from the naturalized
// data set of the displayed object only. The shapes are those the loader's metadata provider gives
// (checked against the real provider in `cornerstone.realIdentity.test.ts`).

const FULL = {
  PatientName: { Alphabetic: "Doe^Jane^^^" },
  PatientID: "ID-123",
  PatientBirthDate: "19700131",
  StudyDate: "20200102",
  StudyDescription: "Head CT",
  SeriesNumber: 3,
  SeriesDescription: "Axial",
  ImageLaterality: "L",
  Laterality: "R",
  ImageOrientationPatient: [1, 0, 0, 0, 1, 0],
};

describe("identityOf", () => {
  it("shows every AC 12 attribute from the object", () => {
    expect(identityOf(FULL)).toEqual({
      patientName: "Doe, Jane",
      patientId: "ID-123",
      birthDate: "1970-01-31",
      studyDate: "20200102",
      studyDescription: "Head CT",
      seriesNumber: "3",
      seriesDescription: "Axial",
      laterality: "L",
      markers: { right: "L", left: "R", bottom: "P", top: "A" },
    });
  });

  it.each([
    ["Patient's Name", "PatientName", "patientName"],
    ["Patient ID", "PatientID", "patientId"],
    ["Patient's Birth Date", "PatientBirthDate", "birthDate"],
    ["Study Date", "StudyDate", "studyDate"],
    ["Study Description", "StudyDescription", "studyDescription"],
    ["Series Number", "SeriesNumber", "seriesNumber"],
    ["Series Description", "SeriesDescription", "seriesDescription"],
    ["Laterality", "ImageLaterality", "laterality"],
  ] as const)(
    "shows 'not in file' for %s when it is absent, and when it is empty",
    (_n, tag, key) => {
      const { [tag]: _removed, ...absent } = { ...FULL, Laterality: undefined };
      void _removed;
      expect(identityOf(absent)[key]).toBe(NOT_IN_FILE);
      expect(identityOf({ ...absent, [tag]: "" })[key]).toBe(NOT_IN_FILE);
      expect(identityOf({ ...absent, [tag]: "   " })[key]).toBe(NOT_IN_FILE);
    }
  );

  it("shows the Series Number 0, which is a value, and not 'not in file'", () => {
    expect(identityOf({ SeriesNumber: 0 }).seriesNumber).toBe("0");
  });

  it("never fills a value from a default: an empty data set is 'not in file' throughout", () => {
    expect(identityOf({})).toEqual({
      patientName: NOT_IN_FILE,
      patientId: NOT_IN_FILE,
      birthDate: NOT_IN_FILE,
      studyDate: NOT_IN_FILE,
      studyDescription: NOT_IN_FILE,
      seriesNumber: NOT_IN_FILE,
      seriesDescription: NOT_IN_FILE,
      laterality: NOT_IN_FILE,
      markers: null,
    });
  });

  it("drops the padding of a value, and nothing else", () => {
    expect(identityOf({ PatientID: "ID 7 \0 " }).patientId).toBe("ID 7");
  });

  it("joins the values of a multi-valued attribute with a backslash", () => {
    expect(identityOf({ StudyDescription: ["A", "B"] }).studyDescription).toBe("A\\B");
  });
});

describe("Patient's Name", () => {
  it.each([
    ["Doe^Jane^^^", "Doe, Jane"],
    ["Doe^Jane^Quincy^Dr^Jr", "Doe, Jane, Quincy, Dr, Jr"],
    ["Doe^^^^", "Doe"],
    ["^Jane", "Jane"],
    ["Doe", "Doe"],
    ["Doe^Jane ", "Doe, Jane"],
  ])("formats %s as %s", (stored, shown) => {
    expect(identityOf({ PatientName: { Alphabetic: stored } }).patientName).toBe(shown);
    expect(identityOf({ PatientName: stored }).patientName).toBe(shown);
  });

  it("keeps the ideographic and phonetic groups, each formatted, after the alphabetic one", () => {
    expect(
      identityOf({
        PatientName: {
          Alphabetic: "Yamada^Tarou",
          Ideographic: "山田^太郎",
          Phonetic: "やまだ^たろう",
        },
      }).patientName
    ).toBe("Yamada, Tarou = 山田, 太郎 = やまだ, たろう");
    expect(identityOf({ PatientName: "Yamada^Tarou=山田^太郎" }).patientName).toBe(
      "Yamada, Tarou = 山田, 太郎"
    );
  });

  it.each([[""], ["^^^^"], [{ Alphabetic: "" }], [{ Alphabetic: "^^" }], [{}], [[]], [null], [42]])(
    "is 'not in file' for an empty name (%j)",
    (value) => {
      expect(identityOf({ PatientName: value }).patientName).toBe(NOT_IN_FILE);
    }
  );
});

describe("Patient's Birth Date", () => {
  it.each([
    ["19700131", "1970-01-31"],
    ["19800229", "1980-02-29"], // a leap year
    ["20000229", "2000-02-29"], // divisible by 400
    ["19000101", "1900-01-01"],
    ["20241231", "2024-12-31"],
  ])("shows the valid DA date %s as %s", (stored, shown) => {
    expect(formatBirthDate(stored)).toBe(shown);
    expect(identityOf({ PatientBirthDate: stored }).birthDate).toBe(shown);
  });

  it.each([
    ["19810229"], // 1981 is not a leap year
    ["19000229"], // divisible by 100, not by 400
    ["19801301"], // month 13
    ["19800001"], // month 0
    ["19800100"], // day 0
    ["19800431"], // April has 30 days
    ["00000000"],
    ["1980-02-29"],
    ["198002"],
    ["1980.02.29"],
    ["UNKNOWN"],
    ["198002290"],
    ["1980022 "],
  ])("shows the present value %s exactly as stored, never converted or corrected", (stored) => {
    expect(identityOf({ PatientBirthDate: stored }).birthDate).toBe(stored.replace(/ +$/, ""));
  });

  it("is 'not in file' when absent or empty, and never a date from elsewhere", () => {
    expect(formatBirthDate(undefined)).toBe(NOT_IN_FILE);
    expect(identityOf({ PatientBirthDate: "" }).birthDate).toBe(NOT_IN_FILE);
    expect(identityOf({ StudyDate: "20200102" }).birthDate).toBe(NOT_IN_FILE);
  });
});

describe("laterality", () => {
  it("prefers Image Laterality (0020,0062) over Laterality (0020,0060)", () => {
    expect(identityOf({ ImageLaterality: "L", Laterality: "R" }).laterality).toBe("L");
  });

  it("uses Laterality (0020,0060) when it is the only one", () => {
    expect(identityOf({ Laterality: "R" }).laterality).toBe("R");
    expect(identityOf({ ImageLaterality: "", Laterality: "R" }).laterality).toBe("R");
  });

  // The human's decision of 2026-11-28: SR-017 AC 12 names Frame Laterality (0020,9072) of enhanced objects.
  describe("Frame Laterality of an enhanced object", () => {
    const anatomy = (laterality: string) => ({
      FrameAnatomySequence: [{ FrameLaterality: laterality }],
    });

    it("is read from the Shared Functional Groups", () => {
      expect(identityOf({ SharedFunctionalGroupsSequence: [anatomy("R")] }).laterality).toBe("R");
    });

    it("is read from the Per-frame Functional Groups of the displayed frame", () => {
      const dataSet = { PerFrameFunctionalGroupsSequence: [anatomy("L"), anatomy("R"), {}] };
      expect(identityOf(dataSet, 0).laterality).toBe("L");
      expect(identityOf(dataSet, 1).laterality).toBe("R");
      expect(identityOf(dataSet, 2).laterality).toBe(NOT_IN_FILE);
    });

    it("reads a sequence given as one item rather than a list", () => {
      expect(
        identityOf({
          SharedFunctionalGroupsSequence: { FrameAnatomySequence: { FrameLaterality: "B" } },
        }).laterality
      ).toBe("B");
    });

    it("comes after Image Laterality, Laterality, and then the shared group before the frame's", () => {
      const groups = {
        SharedFunctionalGroupsSequence: [anatomy("S")],
        PerFrameFunctionalGroupsSequence: [anatomy("F")],
      };
      expect(identityOf({ ...groups, ImageLaterality: "L", Laterality: "R" }).laterality).toBe("L");
      expect(identityOf({ ...groups, Laterality: "R" }).laterality).toBe("R");
      expect(identityOf(groups).laterality).toBe("S");
      expect(identityOf({ PerFrameFunctionalGroupsSequence: [anatomy("F")] }).laterality).toBe("F");
    });

    it("is 'not in file' when empty or absent", () => {
      expect(identityOf({ SharedFunctionalGroupsSequence: [anatomy("")] }).laterality).toBe(
        NOT_IN_FILE
      );
      expect(identityOf({ SharedFunctionalGroupsSequence: [{}] }).laterality).toBe(NOT_IN_FILE);
      expect(
        identityOf({ SharedFunctionalGroupsSequence: [{ FrameAnatomySequence: [] }] }).laterality
      ).toBe(NOT_IN_FILE);
    });
  });

  it("is 'not in file' when neither is there", () => {
    expect(identityOf({}).laterality).toBe(NOT_IN_FILE);
    expect(identityOf({ ImageLaterality: "", Laterality: "" }).laterality).toBe(NOT_IN_FILE);
  });
});

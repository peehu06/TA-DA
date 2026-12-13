// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { GardenScenery } from "../features/sanctuary/GardenScenery";

const { stickerRender } = vi.hoisted(() => ({ stickerRender: vi.fn() }));

vi.mock("../components/Sticker", async () => {
  const React = await import("react");
  return {
    Sticker: ({ name }: { name: string }) => {
      stickerRender(name);
      return React.createElement("span", { "data-sticker": name });
    },
  };
});

afterEach(() => {
  cleanup();
  stickerRender.mockClear();
});

it("does not rerender unchanged garden scenery on a timer display tick", () => {
  function TimerPreview() {
    const [seconds, setSeconds] = useState(0);
    return (
      <>
        <button onClick={() => setSeconds((value) => value + 1)}>
          Advance display second
        </button>
        <output>{seconds}</output>
        <GardenScenery scene="twilight" decorations motion />
      </>
    );
  }

  render(<TimerPreview />);
  const initialRenderCount = stickerRender.mock.calls.length;
  expect(initialRenderCount).toBe(9);

  fireEvent.click(
    screen.getByRole("button", { name: "Advance display second" }),
  );

  expect(screen.getByText("1").textContent).toBe("1");
  expect(stickerRender).toHaveBeenCalledTimes(initialRenderCount);
});

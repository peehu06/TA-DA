import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { MobileNavigation } from "../components/MobileNavigation";

afterEach(cleanup);

function renderMobileNavigation(pathname: string) {
  const onQuickAdd = vi.fn();
  const onOpenMore = vi.fn();
  render(
    <MemoryRouter initialEntries={[pathname]}>
      <MobileNavigation
        pageTitle="Test page"
        menuOpen={false}
        quickAddDisabled={false}
        onQuickAdd={onQuickAdd}
        onOpenMore={onOpenMore}
      />
    </MemoryRouter>,
  );
  return { onQuickAdd, onOpenMore };
}

it("keeps the five primary destinations and marks the current route", () => {
  renderMobileNavigation("/focus");

  const navigation = screen.getByRole("navigation", {
    name: "Mobile primary navigation",
  });
  expect(navigation.querySelectorAll("a")).toHaveLength(4);
  expect(screen.getByRole("link", { name: "Home" }).getAttribute("href")).toBe(
    "/",
  );
  expect(
    screen.getByRole("link", { name: "Focus" }).getAttribute("aria-current"),
  ).toBe("page");
  expect(screen.getByRole("button", { name: "More" })).toBeDefined();
});

it("offers quick add and reminder access in the compact header", () => {
  const { onQuickAdd } = renderMobileNavigation("/tasks");

  fireEvent.click(screen.getByRole("button", { name: "Quick add task" }));
  expect(onQuickAdd).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole("link", { name: "Reminder Center" }).getAttribute("href"),
  ).toBe("/reminders");
});

it("opens More navigation and marks it active for secondary destinations", () => {
  const { onOpenMore } = renderMobileNavigation("/settings");
  const more = screen.getByRole("button", { name: "More" });

  expect(more.getAttribute("aria-current")).toBe("page");
  fireEvent.click(more);
  expect(onOpenMore).toHaveBeenCalledWith(more);
});

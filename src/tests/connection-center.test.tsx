import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ConnectionCenter } from "../features/workspace/ConnectionCenter";

afterEach(cleanup);

describe("Connection Center", () => {
  it("separates network, server, authentication, and authoritative record status", () => {
    render(
      <ConnectionCenter
        address="https://workspace.example.test"
        networkOnline={true}
        serverStatus="TA-DA server responds"
        serverIdentity="11111111-1111-4111-8111-111111111111"
        authenticationStatus="Signed in"
        authoritativeResponseAt={null}
      />,
    );

    expect(screen.getByText("Online according to this device")).toBeVisible();
    expect(screen.getByText("TA-DA server responds")).toBeVisible();
    expect(screen.getByText("Signed in")).toBeVisible();
    expect(
      screen.getByText(
        "No authoritative record response has been confirmed in this app session.",
      ),
    ).toBeVisible();
    expect(
      screen.getByText("https://workspace.example.test", { selector: "code" }),
    ).toBeVisible();
  });

  it("provides accurate phone guidance and states that PWA installation does not connect", () => {
    render(
      <ConnectionCenter
        address="http://127.0.0.1:8787"
        networkOnline={false}
        serverStatus="Server is unavailable"
        authenticationStatus="Sign-in required"
        authoritativeResponseAt={null}
      />,
    );

    fireEvent.click(
      screen.getByText("Set up a phone, tablet, or another computer"),
    );
    fireEvent.click(
      screen.getByText("Server start, stop, and troubleshooting"),
    );
    expect(screen.getByText(/reachable only on this device/i)).toBeVisible();
    expect(
      screen.getByText(/Installing TA-DA does not connect to the server/i),
    ).toBeVisible();
    expect(
      screen.getByText(/does not start, restart, or stop the server process/i),
    ).toBeVisible();
  });
});

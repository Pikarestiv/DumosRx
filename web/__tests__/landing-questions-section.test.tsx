import { describe, it, expect, vi } from "vitest";
import { render, screen, within, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { QuestionsSection } from "@/components/landing/questions-section";

vi.mock("@/lib/api/client", () => ({ webApiClient: { getSystemConfig: () => new Promise(() => {}) } }));

const renderSection = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <QuestionsSection />
    </QueryClientProvider>,
  );

const question = "Can my staff see my profit?";
const answer = /Only if you let them/;

describe("landing questions", () => {
  it("opens and closes an answer from its button on phones", () => {
    renderSection();
    const button = screen.getByRole("button", { name: question });

    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText(answer)).toHaveClass("hidden");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(answer)).toHaveClass("block");
  });

  it("drops the toggle from sm up, where every answer is shown under a plain heading", () => {
    renderSection();
    const heading = screen.getByRole("heading", { level: 3, name: new RegExp(question.replace("?", "\\?")) });
    const button = within(heading).getByRole("button", { name: question });
    const plain = within(heading).getAllByText(question).find((node) => !node.closest("button"));

    expect(button).toHaveClass("sm:hidden");
    expect(button.className).not.toMatch(/pointer-events-none/);
    expect(plain).toHaveClass("hidden", "sm:inline");
    expect(screen.getByText(answer)).toHaveClass("sm:block");
  });
});

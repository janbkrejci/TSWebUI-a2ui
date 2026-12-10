import { screen } from "@testing-library/react"
import { expect, it } from "vitest"
import { runGuarded, settleBody, TestBodyAborted } from "../../testing/testGuard"
import { minimal, renderTable } from "./test-support"

it("renderTable refuses to render in an aborted body", async () => {
  const controller = new AbortController()
  controller.abort()
  const run = runGuarded(controller.signal, () => renderTable(minimal))
  await expect(run).rejects.toBeInstanceOf(TestBodyAborted)
  await settleBody(1_000)
  expect(screen.queryByRole("table")).toBeNull()
})

import { act, render } from "@testing-library/react"
import type { JsonValue } from "@tswebui/protocol/types"
import { type ReactNode, useRef } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { FormProvider, type FormProviderProps, FormTabProvider, useFormApi } from "./FormProvider"
import type { FormApi, FormFlagBinding } from "./types"
import { type FormFieldState, type UseFormFieldOptions, useFormField } from "./useFormField"

type FieldProps = Omit<UseFormFieldOptions, "elementRef" | "checks" | "valuePath"> & {
  valuePath?: string | undefined
  checks?: readonly string[]
  out: Record<string, FormFieldState>
}

function Field(props: FieldProps): ReactNode {
  const { out, checks = [], valuePath, ...rest } = props
  const elementRef = useRef<HTMLInputElement>(null)
  const state = useFormField({ ...rest, checks, valuePath, elementRef })
  out[props.componentId] = state
  return <input ref={elementRef} aria-label={props.componentId} />
}

function Probe(props: { out: { api: FormApi | null } }): ReactNode {
  props.out.api = useFormApi()
  return null
}

function Form(props: Partial<FormProviderProps> & { children?: ReactNode }): ReactNode {
  return <FormProvider componentId="form" {...props} />
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("FormProvider and useFormField", () => {
  it("registers fields inside a Form and unregisters them on unmount", () => {
    const fields: Record<string, FormFieldState> = {}
    const probe: { api: FormApi | null } = { api: null }
    const view = render(
      <Form>
        <Probe out={probe} />
        <Field componentId="a" valuePath="/f/a" out={fields} />
      </Form>
    )
    expect(fields.a?.inForm).toBe(true)
    expect(probe.api?.fields().map((f) => f.componentId)).toEqual(["a"])
    view.rerender(
      <Form>
        <Probe out={probe} />
      </Form>
    )
    expect(probe.api?.fields()).toEqual([])
  })

  it("records the containing tab and reports its errors after submit", () => {
    const fields: Record<string, FormFieldState> = {}
    const probe: { api: FormApi | null } = { api: null }
    render(
      <Form>
        <Probe out={probe} />
        <FormTabProvider tab={2}>
          <Field componentId="a" valuePath="/f/a" checks={["Required"]} out={fields} />
        </FormTabProvider>
      </Form>
    )
    expect(fields.a?.tab).toBe(2)
    expect(probe.api?.fields()[0]?.tab).toBe(2)
    expect(probe.api?.tabsWithErrors().size).toBe(0)
    act(() => {
      probe.api?.requestSubmit("submit")
    })
    expect([...(probe.api?.tabsWithErrors() ?? [])]).toEqual([2])
    expect(fields.a?.message).toBe("Required")
  })

  it("passes inherited disabled and readOnly on the first render", () => {
    const fields: Record<string, FormFieldState> = {}
    const seen: boolean[] = []
    function Spy(): ReactNode {
      const ref = useRef<HTMLElement>(null)
      seen.push(
        useFormField({ componentId: "s", valuePath: "/s", checks: [], elementRef: ref }).disabled
      )
      return null
    }
    render(
      <Form disabled readOnly>
        <Spy />
        <Field componentId="a" valuePath="/f/a" out={fields} />
      </Form>
    )
    expect(seen[0]).toBe(true)
    expect(fields.a).toMatchObject({ disabled: true, readOnly: true })
  })

  it("shows client errors after blur in touched mode and only after submit in submit mode", () => {
    const fields: Record<string, FormFieldState> = {}
    const probe: { api: FormApi | null } = { api: null }
    const view = render(
      <Form>
        <Field componentId="a" valuePath="/f/a" checks={["Required"]} out={fields} />
      </Form>
    )
    expect(fields.a?.clientError).toBeUndefined()
    act(() => fields.a?.markTouched())
    expect(fields.a?.clientError).toBe("Required")
    view.unmount()

    render(
      <Form validationMode="submit">
        <Probe out={probe} />
        <Field componentId="b" valuePath="/f/b" checks={["Required"]} out={fields} />
      </Form>
    )
    act(() => fields.b?.markTouched())
    expect(fields.b?.clientError).toBeUndefined()
    expect(fields.b?.validationMode).toBe("submit")
    act(() => {
      probe.api?.requestSubmit("submit")
    })
    expect(fields.b?.clientError).toBe("Required")
  })

  it("hides a server error after an edit and restores it when errors change", () => {
    const fields: Record<string, FormFieldState> = {}
    const ui = (errors: JsonValue) => (
      <Form errors={errors}>
        <Field componentId="a" valuePath="/f/a" out={fields} />
      </Form>
    )
    const view = render(ui({ "/f/a": "Taken" }))
    expect(fields.a?.serverError).toBe("Taken")
    act(() => fields.a?.markEdited())
    expect(fields.a?.serverError).toBeUndefined()
    view.rerender(ui({ "/f/a": "Taken" }))
    expect(fields.a?.serverError).toBeUndefined()
    view.rerender(ui({ "/f/a": "Still taken" }))
    expect(fields.a?.serverError).toBe("Still taken")
  })

  it("blocks submit while an upload is pending", () => {
    const fields: Record<string, FormFieldState> = {}
    const probe: { api: FormApi | null } = { api: null }
    render(
      <Form>
        <Probe out={probe} />
        <Field componentId="up" valuePath="/f/up" out={fields} />
      </Form>
    )
    let release = (): void => {}
    act(() => {
      release = fields.up?.beginUpload() ?? release
    })
    expect(probe.api?.requestSubmit("submit")).toEqual({
      ok: false,
      reason: "uploadPending",
      pending: 1,
    })
    act(() => release())
    expect(probe.api?.requestSubmit("submit")).toEqual({ ok: true })
  })

  it("collects data through readData without excluded paths", () => {
    const fields: Record<string, FormFieldState> = {}
    const probe: { api: FormApi | null } = { api: null }
    const data: JsonValue = { a: 1, secret: "x" }
    render(
      <Form readData={(path) => (path === "/f" ? data : undefined)}>
        <Probe out={probe} />
        <Field componentId="a" valuePath="/f/a" out={fields} />
        <Field componentId="secret" valuePath="/f/secret" excludeFromSubmit out={fields} />
      </Form>
    )
    expect(probe.api?.collectData("/f")).toEqual({ a: 1 })
  })

  it("delivers notifyCommit to the nearest Form and does nothing outside a Form", () => {
    const fields: Record<string, FormFieldState> = {}
    const probe: { api: FormApi | null } = { api: null }
    const other: { api: FormApi | null } = { api: null }
    vi.spyOn(console, "warn").mockImplementation(() => {})
    render(
      <>
        <Form>
          <Probe out={probe} />
          <Field componentId="a" valuePath="/f/a" out={fields} />
          <FormProvider componentId="inner">
            <Field componentId="nested" valuePath="/f/n" out={fields} />
          </FormProvider>
        </Form>
        <Form componentId="sibling">
          <Probe out={other} />
        </Form>
        <Field componentId="outside" valuePath="/x" out={fields} />
      </>
    )
    const listener = vi.fn()
    const otherListener = vi.fn()
    probe.api?.subscribeCommit(listener)
    other.api?.subscribeCommit(otherListener)
    act(() => fields.a?.notifyCommit(5))
    expect(listener).toHaveBeenLastCalledWith({ componentId: "a", path: "/f/a", value: 5 })
    act(() => fields.nested?.notifyCommit("n"))
    expect(listener).toHaveBeenLastCalledWith({ componentId: "nested", path: "/f/n", value: "n" })
    expect(() => act(() => fields.outside?.notifyCommit(1))).not.toThrow()
    expect(fields.outside?.inForm).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)
    expect(otherListener).not.toHaveBeenCalled()
  })

  it("treats a nested Form as a container with a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const fields: Record<string, FormFieldState> = {}
    const probe: { api: FormApi | null } = { api: null }
    render(
      <Form>
        <Probe out={probe} />
        <FormProvider componentId="inner" disabled>
          <Field componentId="n" valuePath="/f/n" out={fields} />
        </FormProvider>
      </Form>
    )
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]?.[0]).toContain("Nested Form 'inner'")
    expect(probe.api?.fields().map((f) => f.componentId)).toEqual(["n"])
    expect(fields.n?.disabled).toBe(false)
  })

  it("keeps standalone state outside a Form", () => {
    const fields: Record<string, FormFieldState> = {}
    const ui = (error: string | undefined) => (
      <Field componentId="s" valuePath="/s" checks={["Required"]} error={error} out={fields} />
    )
    const view = render(ui("Server"))
    expect(fields.s).toMatchObject({ inForm: false, touched: false, serverError: "Server" })
    act(() => fields.s?.markTouched())
    expect(fields.s).toMatchObject({ touched: true, clientError: "Required" })
    act(() => fields.s?.markEdited())
    expect(fields.s?.serverError).toBeUndefined()
    view.rerender(ui("Other"))
    expect(fields.s?.serverError).toBe("Other")
    act(() => fields.s?.notifyCommit(1))
    expect(fields.s?.serverError).toBeUndefined()
    const release = fields.s?.beginUpload()
    expect(() => release?.()).not.toThrow()
  })

  it("hands the dirty and touched bindings to the store; a nested Form's are ignored", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const flag = () => {
      const state: { value: JsonValue | undefined } = { value: false }
      const binding: FormFlagBinding = {
        read: () => state.value,
        write: vi.fn((value: boolean) => {
          state.value = value
        }),
      }
      return { state, binding }
    }
    const dirty = flag()
    const touched = flag()
    const innerDirty = flag()
    const fields: Record<string, FormFieldState> = {}
    const probe: { api: FormApi | null } = { api: null }
    render(
      <Form dirty={dirty.binding} touched={touched.binding}>
        <Probe out={probe} />
        <Field componentId="a" valuePath="/f/a" out={fields} />
        <FormProvider componentId="inner" dirty={innerDirty.binding}>
          <Field componentId="n" valuePath="/f/n" out={fields} />
        </FormProvider>
      </Form>
    )
    expect(probe.api?.isDirty()).toBe(false)
    act(() => fields.n?.markEdited())
    act(() => fields.a?.markEdited())
    expect(dirty.binding.write).toHaveBeenCalledTimes(1)
    expect(dirty.binding.write).toHaveBeenCalledWith(true)
    expect(innerDirty.binding.write).not.toHaveBeenCalled()
    expect(probe.api?.isDirty()).toBe(true)
    act(() => fields.a?.markTouched())
    expect(touched.binding.write).toHaveBeenCalledTimes(1)
    expect(probe.api?.isAnyTouched()).toBe(true)
  })
})

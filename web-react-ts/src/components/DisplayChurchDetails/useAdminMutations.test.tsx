import { ReactNode } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { MockedProvider, MockedResponse } from '@apollo/client/testing'
import { ApolloError, DocumentNode } from '@apollo/client'
import { GraphQLError } from 'graphql'
import i18n from 'lib/i18n'
import { alertSuccess, throwToSentry } from 'global-utils'
import { displayError } from 'utils/errorHandler'
import { DISPLAY_COUNCIL } from 'pages/directory/display/ReadQueries'
import {
  ADD_COUNCIL_ASSISTANT_ADMIN,
  MAKE_COUNCIL_ADMIN,
  PROMOTE_COUNCIL_ASSISTANT_ADMIN,
  REMOVE_COUNCIL_ADMIN,
  REMOVE_COUNCIL_ASSISTANT_ADMIN,
  REPLACE_COUNCIL_ADMIN,
} from './AdminMutations'
import useAdminMutations, { AdminMutations } from './useAdminMutations'

vi.mock('global-utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('global-utils')>()
  return { ...actual, alertSuccess: vi.fn(), throwToSentry: vi.fn() }
})

// Only `displayError` is stubbed; `isPermissionError` stays real so the
// permission/non-permission split is driven by the actual error message.
vi.mock('utils/errorHandler', async (importOriginal) => {
  const actual = await importOriginal<typeof import('utils/errorHandler')>()
  return { ...actual, displayError: vi.fn() }
})

beforeAll(async () => {
  await i18n.changeLanguage('en')
})

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

const CHURCH_ID = 'council-1'

const refetchMock: MockedResponse = {
  request: { query: DISPLAY_COUNCIL, variables: { id: CHURCH_ID } },
  result: { data: { councils: [] } },
}

const renderMutations = (mocks: MockedResponse[]) =>
  renderHook(() => useAdminMutations('Council', CHURCH_ID), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MockedProvider mocks={mocks}>{children}</MockedProvider>
    ),
  })

type Case = {
  action: keyof AdminMutations
  args: [string] | [string, string]
  query: DocumentNode
  variables: Record<string, string>
  success: string
  sentryLabel: string
}

const cases: Case[] = [
  {
    action: 'makePrimary',
    args: ['m-1'],
    query: MAKE_COUNCIL_ADMIN,
    variables: { councilId: CHURCH_ID, adminId: 'm-1' },
    success: 'Council Primary Admin has been assigned',
    sentryLabel: 'Error updating primary admin',
  },
  {
    action: 'replacePrimary',
    args: ['new-1', 'old-1'],
    query: REPLACE_COUNCIL_ADMIN,
    variables: { councilId: CHURCH_ID, newAdminId: 'new-1', oldAdminId: 'old-1' },
    success: 'Council Primary Admin has been assigned',
    sentryLabel: 'Error updating primary admin',
  },
  {
    action: 'removePrimary',
    args: ['m-1'],
    query: REMOVE_COUNCIL_ADMIN,
    variables: { councilId: CHURCH_ID, adminId: 'm-1' },
    success: 'Council Primary Admin has been removed',
    sentryLabel: 'Error removing primary admin',
  },
  {
    action: 'addAssistant',
    args: ['m-1'],
    query: ADD_COUNCIL_ASSISTANT_ADMIN,
    variables: { councilId: CHURCH_ID, adminId: 'm-1' },
    success: 'Assistant Admin added successfully',
    sentryLabel: 'Error adding assistant admin',
  },
  {
    action: 'removeAssistant',
    args: ['m-1'],
    query: REMOVE_COUNCIL_ASSISTANT_ADMIN,
    variables: { councilId: CHURCH_ID, adminId: 'm-1' },
    success: 'Assistant Admin removed successfully',
    sentryLabel: 'Error removing assistant admin',
  },
  {
    action: 'promoteAssistant',
    args: ['m-1'],
    query: PROMOTE_COUNCIL_ASSISTANT_ADMIN,
    variables: { councilId: CHURCH_ID, adminId: 'm-1' },
    success: 'Assistant Admin promoted to Primary Admin',
    sentryLabel: 'Error promoting assistant admin',
  },
]

const call = (mutations: AdminMutations, { action, args }: Case) =>
  (mutations[action] as (...a: string[]) => Promise<boolean>)(...args)

describe('useAdminMutations (Council)', () => {
  describe.each(cases)('$action', (testCase) => {
    it('sends the right document and variables, refetches, and reports success', async () => {
      const onMutation = vi.fn(() => ({ data: {} }))
      const onRefetch = vi.fn(() => ({ data: { councils: [] } }))
      const { result } = renderMutations([
        { request: { query: testCase.query, variables: testCase.variables }, result: onMutation },
        { ...refetchMock, result: onRefetch },
      ])

      let outcome: boolean | undefined
      await act(async () => {
        outcome = await call(result.current, testCase)
      })

      expect(outcome).toBe(true)
      expect(onMutation).toHaveBeenCalledTimes(1)
      // awaitRefetchQueries: the refetch has run before the action resolves.
      expect(onRefetch).toHaveBeenCalledTimes(1)
      expect(alertSuccess).toHaveBeenCalledWith(testCase.success)
      expect(displayError).not.toHaveBeenCalled()
      expect(throwToSentry).not.toHaveBeenCalled()
    })

    it('resolves false, shows an error and reports to Sentry on a failure', async () => {
      const error = new Error('network down')
      const { result } = renderMutations([
        { request: { query: testCase.query, variables: testCase.variables }, error },
      ])

      let outcome: boolean | undefined
      await act(async () => {
        outcome = await call(result.current, testCase)
      })

      expect(outcome).toBe(false)
      expect(alertSuccess).not.toHaveBeenCalled()
      expect(displayError).toHaveBeenCalledTimes(1)
      expect(displayError).toHaveBeenCalledWith(
        'Unable to update admin',
        expect.any(ApolloError)
      )
      expect(throwToSentry).toHaveBeenCalledTimes(1)
      expect(throwToSentry).toHaveBeenCalledWith(
        testCase.sentryLabel,
        expect.any(ApolloError)
      )
    })

    it('resolves false and skips Sentry on a permission refusal', async () => {
      const { result } = renderMutations([
        {
          request: { query: testCase.query, variables: testCase.variables },
          result: { errors: [new GraphQLError('You are not authorized to do this')] },
        },
      ])

      let outcome: boolean | undefined
      await act(async () => {
        outcome = await call(result.current, testCase)
      })

      expect(outcome).toBe(false)
      expect(alertSuccess).not.toHaveBeenCalled()
      expect(displayError).toHaveBeenCalledWith(
        'Unable to update admin',
        expect.any(ApolloError)
      )
      expect(throwToSentry).not.toHaveBeenCalled()
    })
  })
})

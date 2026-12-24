import { CAPABILITY_GROUPS, roleCan } from '../lib/rbac'
import { useStore } from '../store/context'
import { USER_ROLES } from '../types'
import { Button, Panel, ScrollTable } from './ui'

export function RbacMatrix() {
  const { state, dispatch, can } = useStore()
  const editable = can('do.admin')
  return (
    <Panel title="Who can see and do what" actions={editable ? <Button onClick={() => dispatch({ type: 'resetRbac' })}>Reset to defaults</Button> : undefined}>
      <ScrollTable>
        <table className="data min-w-[720px]" data-testid="rbac">
          <thead>
            <tr>
              <th>Permission</th>
              {USER_ROLES.map((role) => (
                <th key={role} className="!text-center">
                  {role}
                </th>
              ))}
            </tr>
          </thead>
          {CAPABILITY_GROUPS.map((group) => (
            <tbody key={group.label}>
              <tr>
                <td colSpan={6} className="!bg-navy !py-1.5 text-[13px] font-bold text-white">
                  {group.label}
                </td>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.label}</td>
                  {USER_ROLES.map((role) => (
                    <td key={role} className="text-center">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-amber"
                        checked={roleCan(state, role, row.id)}
                        disabled={!editable || role === 'Admin' || row.id === 'do.flag' || row.id === 'do.admin'}
                        onChange={(event) => dispatch({ type: 'setRbac', role, capability: row.id, allowed: event.target.checked })}
                        aria-label={`${role}: ${row.label}`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </ScrollTable>
      <p className="mt-2 text-[13px] text-muted">
        Changes apply right away. “See above my level” opens job context to the field while pay and margin stay under their own switches. Raising a flag can never be turned off. In this browser demo these rules shape the app but do not protect data from someone with developer tools. The backend enforces the same matrix on every request.
      </p>
    </Panel>
  )
}

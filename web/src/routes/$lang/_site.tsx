import { createFileRoute, Outlet } from '@tanstack/react-router'
import { SiteShell } from '../../SiteShell'

export const Route = createFileRoute('/$lang/_site')({
  component: SiteLayout,
})

function SiteLayout() {
  const { lang } = Route.useRouteContext()
  return (
    <SiteShell lang={lang}>
      <Outlet />
    </SiteShell>
  )
}

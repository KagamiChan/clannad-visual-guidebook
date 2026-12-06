import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({
      to: '/guide/$route/$page',
      params: { route: 'public', page: '1' },
      replace: true,
    })
  },
})

import { createFileRoute, redirect } from '@tanstack/react-router'
import { sectionLink } from '../manifest'

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({
      ...sectionLink('public/apr-14'),
      replace: true,
    })
  },
})

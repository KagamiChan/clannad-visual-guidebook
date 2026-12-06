import { createFileRoute, redirect } from '@tanstack/react-router'
import { sectionLink } from '../manifest'

export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({
      ...sectionLink('public/1'),
      replace: true,
    })
  },
})

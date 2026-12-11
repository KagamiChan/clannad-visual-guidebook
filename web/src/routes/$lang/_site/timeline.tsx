import { createFileRoute } from '@tanstack/react-router'
import { contentRoute } from '../../../content/page'

export const Route = createFileRoute('/$lang/_site/timeline')(contentRoute('timeline'))

import { createFileRoute } from '@tanstack/react-router'
import { contentRoute } from '../../../content/page'

export const Route = createFileRoute('/$lang/_site/about')(contentRoute('about'))

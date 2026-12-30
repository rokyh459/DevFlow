import { History } from 'lucide-react'
import { ActivityFeed } from '@devflow/kit/activity/Feed'
import { Page } from '@devflow/kit/layout/Page'

export const ActivityPage = () => <Page title="Activity" icon={History}><ActivityFeed /></Page>

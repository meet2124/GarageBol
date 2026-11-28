import { useState } from 'react'
import { RepairItemsEditor, type Row } from '../components/jobs/RepairItemsEditor'

const INITIAL: Row[] = [
  { id: 1, name: 'Engine oil', kind: 'part', placement: null, quantity: 1, unit_price: 350, catalog_key: 'oil_change' },
  { id: 2, name: 'Labour', kind: 'labour', placement: null, quantity: 1, unit_price: 350, catalog_key: null },
  { id: 3, name: 'Mystery part', kind: 'part', placement: null, quantity: 1, unit_price: null, catalog_key: null },
]

export default function RepairEditorHarness() {
  const [rows, setRows] = useState(INITIAL)
  return <RepairItemsEditor rows={rows} onChange={setRows} priceList={[]} readOnly={false} />
}

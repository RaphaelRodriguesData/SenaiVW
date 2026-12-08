import { createRoot } from 'react-dom/client'
import { VrApp, type Variant } from './VrApp'
import './vr.css'

const root = document.getElementById('root')!
const variant = (root.dataset.variant as Variant | undefined) ?? 'linha'
createRoot(root).render(<VrApp variant={variant} />)

// @ts-nocheck -- vendored avataaars SVG library (see avataaars/README-VENDOR.md)
import * as React from 'react'

import Eyebrow from './eyebrow'
import Eyes from './eyes'
import Mouth from './mouth'
import Nose from './nose' // <-- LA CORRECTION EST LÀ ! On enlève "/Default"
export default class Face extends React.Component {
  render () {
    return (
      <g id='Face' transform='translate(76.000000, 82.000000)' fill='#000000'>
        <Mouth />
        <Nose />
        <Eyes />
        <Eyebrow />
      </g>
    )
  }
}

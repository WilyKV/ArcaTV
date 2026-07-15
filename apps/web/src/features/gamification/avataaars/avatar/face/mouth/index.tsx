// @ts-nocheck -- vendored avataaars SVG library (see avataaars/README-VENDOR.md)
import * as React from 'react'

import Concerned from './Concerned'
import Default from './Default'
import Disbelief from './Disbelief'
import Eating from './Eating'
import Grimace from './Grimace'
import Sad from './Sad'
import ScreamOpen from './ScreamOpen'
import Serious from './Serious'
import Smile from './Smile'
import Tongue from './Tongue'
import Twinkle from './Twinkle'
import Normal from './Normal'
import Banana from './Banana'

import Vomit from './Vomit'
import { MouthOption, Selector } from '../../../options'

export default class Mouth extends React.Component {
  render () {
    return (
      <Selector defaultOption={Default} option={MouthOption}>
        <Concerned />
        <Default />
          <Normal />
               <Banana />
          
        <Disbelief />
        <Eating />
        <Grimace />
        <Sad />
        <ScreamOpen />
        <Serious />
        <Smile />
        <Tongue />
        <Twinkle />
        <Vomit />
      </Selector>
    )
  }
}

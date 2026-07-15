// @ts-nocheck -- vendored avataaars SVG library (see avataaars/README-VENDOR.md)
import * as React from 'react'

import Avatar, { AvatarStyle } from './avatar'
import { OptionContext, allOptions } from './options'
import { AvataaarsOptionContext } from './options/context'

export { default as Avatar, AvatarStyle } from './avatar'
export { Option, OptionContext, allOptions } from './options'

import {default as PieceComponent} from './avatar/piece';

export interface Props {
  avatarStyle: string
  className?: string;
  style?: React.CSSProperties
  topType?: string
  accessoriesType?: string
  hairColor?: string
  facialHairType?: string
  facialHairColor?: string
  clotheType?: string
  clotheColor?: string
  graphicType?: string
  eyeType?: string
  eyebrowType?: string
  mouthType?: string
  skinColor?: string
  noseType?: string
  pieceType?:string
  pieceSize?:string
  viewBox?:string
  width?:string
  height?:string
}

// React 19 removed the legacy context API (childContextTypes/getChildContext).
// We now feed the same OptionContext instance through a modern Provider.
export default class AvatarComponent extends React.Component<Props> {
  private optionContext: OptionContext = new OptionContext(allOptions)

  constructor (props: Props) {
    super(props)
    this.updateOptionContext(props)
  }

  render () {
    const { avatarStyle, style, className, viewBox, width, height } = this.props
    // Keep the shared instance in sync with the latest props before rendering
    // the tree that reads from it.
    this.updateOptionContext(this.props)
    return (
      <AvataaarsOptionContext.Provider value={this.optionContext}>
        <Avatar avatarStyle={avatarStyle as AvatarStyle} style={style} className={className} viewBox={viewBox} width={width} height={height} />
      </AvataaarsOptionContext.Provider>
    )
  }

  private updateOptionContext (props: Props) {
    const data: { [index: string]: string } = {}
    for (const option of allOptions) {
      const value = props[option.key]
      if (!value) {
        continue
      }
      data[option.key] = value
    }
    this.optionContext.setData(data)
  }
}

export class Piece extends React.Component<Props> {
  private optionContext: OptionContext = new OptionContext(allOptions)

  constructor (props: Props) {
    super(props)
    this.updateOptionContext(props)
  }

  render () {
    const { avatarStyle, style, pieceType, pieceSize, viewBox } = this.props
    this.updateOptionContext(this.props)
    return (
      <AvataaarsOptionContext.Provider value={this.optionContext}>
        <PieceComponent avatarStyle={avatarStyle as AvatarStyle} style={style} pieceType={pieceType} pieceSize={pieceSize} viewBox={viewBox}/>
      </AvataaarsOptionContext.Provider>
    )
  }

  private updateOptionContext (props: Props) {
    const data: { [index: string]: string } = {}
    for (const option of allOptions) {
      const value = props[option.key]
      if (!value) {
        continue
      }
      data[option.key] = value
    }
    this.optionContext.setData(data)
  }
}

// @ts-nocheck -- vendored avataaars SVG library (see avataaars/README-VENDOR.md)
import * as React from 'react'

export default class EyeHappy extends React.Component {
  static optionValue = 'EyeHappy'

  render () {
    return (
      <g
        id='Eyes/Happy-^^'
        transform='translate(0.000000, 8.000000)'
        fillOpacity='0.599999964'>
        
        {/* Oeil gauche : On utilise la forme de l'oeil fermé et on la décale vers la gauche avec translate(-51.25, 0). On inverse aussi la rotation (4 au lieu de -4) pour la symétrie. */}
        <g transform='translate(-51.25, 0)'>
          <path
            d='M70.4123979,24.204889 C72.2589064,20.4060854 76.4166529,17.7575774 81.2498107,17.7575774 C86.065907,17.7575774 90.2113521,20.3874194 92.0675822,24.1647016 C92.618991,25.2867751 91.8343342,26.2050591 91.0428374,25.5246002 C88.5917368,23.4173607 85.1109468,22.1013658 81.2498107,22.1013658 C77.5094365,22.1013658 74.1259889,23.3363293 71.6897696,25.3292186 C70.7990233,26.0578718 69.8723316,25.3159619 70.4123979,24.204889 Z'
            id='Happy-Left'
            transform='translate(81.252230, 21.757577) rotate(4.000000) translate(-81.252230, -21.757577) '
          />
        </g>

        {/* Oeil droit : Exactement le même que ton clin d'oeil */}
        <path
          d='M70.4123979,24.204889 C72.2589064,20.4060854 76.4166529,17.7575774 81.2498107,17.7575774 C86.065907,17.7575774 90.2113521,20.3874194 92.0675822,24.1647016 C92.618991,25.2867751 91.8343342,26.2050591 91.0428374,25.5246002 C88.5917368,23.4173607 85.1109468,22.1013658 81.2498107,22.1013658 C77.5094365,22.1013658 74.1259889,23.3363293 71.6897696,25.3292186 C70.7990233,26.0578718 69.8723316,25.3159619 70.4123979,24.204889 Z'
          id='Happy-Right'
          transform='translate(81.252230, 21.757577) rotate(-4.000000) translate(-81.252230, -21.757577) '
        />
      </g>
    )
  }
}
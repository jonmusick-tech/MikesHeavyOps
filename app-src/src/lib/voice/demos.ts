import type { AppState } from '../../types'
import type { DetectedLang } from '../../typesOps'
import { crewMembers } from '../crew'

export interface DemoScript {
  id: string
  title: string
  scene: string
  lang: DetectedLang
  /** Simulated site noise in dBA, and the matching 0 to 1 score. */
  db: number
  noise: number
  raw: string
  en: string
  es: string
}

/** The kind of small spelling drift a speech engine produces for an unfamiliar name. */
export function mishear(name: string): string {
  const swaps: [RegExp, string][] = [
    [/^J/, 'H'],
    [/rr/, 'r'],
    [/z$/, 's'],
    [/s$/, 'z'],
    [/v/, 'b'],
    [/ll/, 'y'],
    [/th/, 't'],
    [/er$/, 'ar'],
    [/e$/, 'i'],
  ]
  for (const [from, to] of swaps) if (from.test(name)) return name.replace(from, to)
  return `${name}e`
}

export function demoScripts(state: AppState): DemoScript[] {
  const takt = state.tasks.find((row) => row.id === state.optimizer.takt.taskId)
  const pipeCrew = state.crews.find((row) => row.id === takt?.crewId) ?? state.crews[0]
  const members = crewMembers(state, pipeCrew)
  const boss = members.find((row) => row.id === pipeCrew?.foremanId)?.name ?? 'the foreman'
  const op = members.find((row) => row.role === 'Operator')?.name ?? members[1]?.name ?? 'the operator'
  const hand = members.filter((row) => row.role === 'Laborer').pop()?.name ?? 'the laborer'
  const superName = state.rateBook.employees.find((row) => row.role === 'Superintendent')?.name ?? 'the super'
  const big = state.equipment.find((row) => /336|320/.test(row.name) && row.status === 'Active')
  const model = big?.name.match(/\d{3}/)?.[0] ?? '336'

  return [
    {
      id: 'caliche',
      title: 'Excavator stuck in caliche',
      scene: 'Beside a running mini-ex',
      lang: 'en',
      db: 94,
      noise: 0.82,
      raw: `Hey this is ${boss}, about ten fifteen. The mini ex is dying in this clutch, it's like digging concrete. We booked four hours on this bench and it's gonna take more like nine. We only opened fifty feet so far. Pipe crew's standing around, five guys. Can we swap to the ${model} or get a hammer out here?`,
      en: `This is ${boss}, about 10:15. The mini excavator is struggling in this caliche. We booked 4 hours on this trench and it will take closer to 9. We have only opened 50 feet so far. The pipe crew is standing by, five people. Can we swap to the ${model} or bring a hammer?`,
      es: `Habla ${boss}, como a las 10:15. La mini excavadora batalla con este caliche. Programamos 4 horas para esta zanja y va a tomar unas 9. Solo hemos abierto 50 pies. La cuadrilla de tubería está parada, cinco personas. ¿Podemos cambiar a la ${model} o traer un martillo?`,
    },
    {
      id: 'horas',
      title: 'Horas de cuadrilla y un enfermo',
      scene: 'Compactor in the background',
      lang: 'es',
      db: 88,
      noise: 0.64,
      raw: `Buenas tardes, habla ${boss}. La cuadrilla trabajó ocho horas hoy, menos ${hand} que se reportó enfermo en la mañana. ${op.split(' ')[0]} ${mishear(op.split(' ').slice(1).join(' '))} hizo diez horas en la ${model}, dos de tiempo extra. Abrimos sesenta pies de sanja y pusimos la graba. Para mañana necesitamos quince toneladas más de graba antes de las siete.`,
      en: `Good afternoon, this is ${boss}. The crew worked 8 hours today, except ${hand}, who called in sick this morning. ${op} ran 10 hours on the ${model}, 2 of them overtime. We opened 60 feet of trench and placed the gravel. For tomorrow we need 15 more tons of gravel before 7.`,
      es: `Buenas tardes, habla ${boss}. La cuadrilla trabajó 8 horas hoy, menos ${hand}, que se reportó enfermo en la mañana. ${op} hizo 10 horas en la ${model}, 2 de tiempo extra. Abrimos 60 pies de zanja y pusimos la grava. Para mañana necesitamos 15 toneladas más de grava antes de las 7.`,
    },
    {
      id: 'spanglish',
      title: 'Pipe run, short on couplings',
      scene: 'Spanglish over wind',
      lang: 'mixed',
      db: 91,
      noise: 0.76,
      raw: `Okay so la zanja is open, pusimos ocho palos of the eighty inch pipe and we're going good. Pero nos faltan six couplings, y el travel for the bedding never showed up. Necesitamos fifteen yards de grava tomorrow antes de las seven or la cuadrilla se queda parada. Tell ${superName.split(' ')[0]} ${mishear(superName.split(' ').slice(1).join(' '))} por favor.`,
      en: `The trench is open, we set 8 sticks of the 8-inch pipe and it is going well. But we are short 6 couplings, and the bedding gravel never arrived. We need 15 yards of gravel tomorrow before 7 or the crew will be standing. Please tell ${superName}.`,
      es: `La zanja está abierta, pusimos 8 tramos de tubería de 8 pulgadas y vamos bien. Pero nos faltan 6 coples, y la grava para la cama nunca llegó. Necesitamos 15 yardas de grava mañana antes de las 7 o la cuadrilla se queda parada. Avísenle a ${superName}, por favor.`,
    },
    {
      id: 'utility',
      title: 'Unmarked duct bank, verbal direction',
      scene: 'Traffic and a generator',
      lang: 'en',
      db: 86,
      noise: 0.58,
      raw: `This is ${boss}, one forty pm. We hit an unmarked duct bank at the lateral, it's not on the blue stake marks. Nobody hurt. Five guys and the ${model} sat for two and a half hours. The inspector told us verbally to dig around it and poor fourteen yards of slurry, said they'd pay for it. That's extra work, we need a change order on this.`,
      en: `This is ${boss}, 1:40 PM. We hit an unmarked duct bank at the lateral. It was not on the Blue Stake marks. Nobody was hurt. Five people and the ${model} stood by for 2.5 hours. The inspector told us verbally to dig around it and pour 14 yards of slurry, and said they would pay for it. This is extra work and needs a change order.`,
      es: `Habla ${boss}, 1:40 PM. Pegamos en un banco de ductos sin marcar en el lateral. No estaba en las marcas de Blue Stake. Nadie salió lastimado. Cinco personas y la ${model} esperaron 2.5 horas. El inspector nos dijo verbalmente que excaváramos alrededor y coláramos 14 yardas de lechada, y que lo pagarían. Es trabajo extra y necesita orden de cambio.`,
    },
    {
      id: 'pour',
      title: 'Hold the pour, wind is up',
      scene: 'Gusts across the mic',
      lang: 'en',
      db: 90,
      noise: 0.72,
      raw: `Headwall crew here, reebar inspection passed and we're checking gray on the east side. Wind is about twenty five and humidity is like twelve percent. Concrete plant has us on the four thousand pie mix. I say we hold the poor till five am tomorrow.`,
      en: `Headwall crew. The rebar inspection passed and we are checking grade on the east side. Wind is about 25 mph and humidity is about 12 percent. The plant has us on the 4,000 PSI mix. Recommend holding the pour until 5 AM tomorrow.`,
      es: `Cuadrilla del cabezal. La inspección de varilla pasó y estamos revisando el nivel en el lado este. El viento está a unas 25 mph y la humedad en 12 por ciento. La planta nos tiene con la mezcla de 4,000 PSI. Recomiendo esperar el colado hasta mañana a las 5 AM.`,
    },
    {
      id: 'alta',
      title: 'Alta de máquina y operador',
      scene: 'Yard office, Spanish',
      lang: 'es',
      db: 71,
      noise: 0.3,
      raw: 'Agrega una excavadora Caterpillar 325, número EX-325, con cuatro mil doscientas horas, a ciento treinta y ocho dólares la hora. También agrega al empleado Miguel Torres como operador.',
      en: 'Add a Caterpillar 325 excavator, unit EX-325, with 4,200 hours, at $138 an hour. Also add employee Miguel Torres as an operator.',
      es: 'Agrega una excavadora Caterpillar 325, número EX-325, con 4,200 horas, a $138 la hora. También agrega al empleado Miguel Torres como operador.',
    },
    {
      id: 'setup',
      title: 'Add iron, people, a job, and a task',
      scene: 'Driving with the window down',
      lang: 'en',
      db: 80,
      noise: 0.5,
      raw: 'Add a new dozer John Deere 750, unit number DZ-75, hour meter thirty one hundred, at one fifteen an hour. Add employee Tanya Brooks as a pipe layer. Create job Oracle Road Waterline for City of Tucson, contract one point four million. Create task pothole utilities for the pipe crew tomorrow, six hours.',
      en: 'Add a new dozer, John Deere 750, unit DZ-75, hour meter 3,100, at $115 an hour. Add employee Tanya Brooks as a pipe layer. Create job Oracle Road Waterline for City of Tucson, contract $1.4 million. Create task "pothole utilities" for the pipe crew tomorrow, 6 hours.',
      es: 'Agrega un dozer nuevo John Deere 750, unidad DZ-75, horómetro 3,100, a $115 la hora. Agrega a la empleada Tanya Brooks como tubera. Crea el proyecto Oracle Road Waterline para City of Tucson, contrato $1.4 millones. Crea la tarea "calas de servicios" para la cuadrilla de tubería mañana, 6 horas.',
    },
  ]
}

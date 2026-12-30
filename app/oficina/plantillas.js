// Plantillas de pauta. El repo es público: solo nombres técnicos, nada de clientes.

const t = (nombre, indicaciones, fotosMin = 1) => ({ nombre, indicaciones, fotosMin });

export const PLANTILLAS = [
  {
    id: 'marmitas',
    nombre: 'Mantención preventiva de marmitas',
    grupos: [
      { nombre: 'Diagnóstico y control', tareas: [
        t('Revisión general y diagnóstico', 'Pruebas de funcionamiento. Chequeo eléctrico: continuidad y voltaje de alimentación.', 2),
        t('Revisar las funciones que controlan la marmita', 'Interruptor, perilla de control, sistema de inclinación y llaves.'),
        t('Revisar el mecanismo de control en todas sus posiciones', 'Recorrido completo de la inclinación. Lubricar, ajustar y apretar.'),
      ] },
      { nombre: 'Partes eléctricas e hidráulicas', tareas: [
        t('Revisar las partes eléctricas', 'Enchufe, cable de alimentación, caja de componentes e interruptor.', 2),
        t('Revisar las partes hidráulicas', 'Válvula de seguridad y nivel de agua de la cámara interna; rellenar si hace falta.'),
      ] },
      { nombre: 'Componentes y ajustes', tareas: [
        t('Revisar los componentes de la marmita', 'Quemadores, inyectores de gas, electrodos y sensores.', 2),
        t('Revisar la base', 'Cuerpo externo, anclajes, soportes, ruedas y fijación a piso.'),
        t('Apretar y ajustar partes móviles, soportes y partes hidráulicas', 'Llaves y conexiones.'),
        t('Lubricación general', 'Partes que lo requieran.'),
        t('Ajustar los frenos', 'Seguro y sistema de inclinación.'),
        t('Apretar y fijar pernos, tornillos, tuercas y bombines', 'Reemplazar o reponer las fijaciones que falten.'),
      ] },
      { nombre: 'Cierre', tareas: [
        t('Pruebas de funcionamiento general', 'Encendido, manipulación y termostato a mínima y máxima temperatura.', 2),
      ] },
    ],
  },
];

// Lo que espera en el teléfono (IndexedDB): fotos, avances y reportes por subir, y la copia
// de los proyectos para verlos sin señal. Una foto sale de aquí solo cuando el servicio
// confirma que llegó a SharePoint. Se guardan ArrayBuffer y no Blob: Safari antiguo pierde Blobs.

const BASE = 'terreno-quempin';

let abierta = null;

function abrir() {
  if (abierta) return abierta;
  abierta = new Promise((resolver, rechazar) => {
    const pedido = indexedDB.open(BASE, 2);
    pedido.onupgradeneeded = () => {
      // Desde la versión 1 (fase 0) solo se agrega: las fotos en cola no se tocan.
      const base = pedido.result;
      if (!base.objectStoreNames.contains('fotos')) base.createObjectStore('fotos', { keyPath: 'id' }).createIndex('creada', 'creada');
      if (!base.objectStoreNames.contains('eventos')) base.createObjectStore('eventos', { keyPath: 'id' }).createIndex('creada', 'creada');
      if (!base.objectStoreNames.contains('datos')) base.createObjectStore('datos');
    };
    pedido.onsuccess = () => {
      // Si otra pestaña trae una versión más nueva de la app, esta no la bloquea.
      pedido.result.onversionchange = () => { pedido.result.close(); abierta = null; };
      resolver(pedido.result);
    };
    pedido.onerror = () => { abierta = null; rechazar(pedido.error); };
  });
  return abierta;
}

async function transaccion(almacen, modo, accion) {
  const base = await abrir();
  return new Promise((resolver, rechazar) => {
    const tx = base.transaction(almacen, modo);
    const resultado = accion(tx.objectStore(almacen));
    tx.oncomplete = () => resolver(resultado.result);
    tx.onerror = () => rechazar(tx.error);
    tx.onabort = () => rechazar(tx.error);
  });
}

function cola(almacen) {
  const agregar = (x) => transaccion(almacen, 'readwrite', (a) => a.put(x));
  return {
    agregar,
    // Leer y escribir en la misma transacción: elegir el momento de una foto mientras sube no se pierde.
    // Los dos devuelven lo que había, o undefined si ya no estaba.
    quitar: (id) => transaccion(almacen, 'readwrite', (a) => {
      const x = a.get(id);
      x.onsuccess = () => a.delete(id);
      return x;
    }),
    cambiar: (id, cambio) => transaccion(almacen, 'readwrite', (a) => {
      const x = a.get(id);
      x.onsuccess = () => { if (x.result) a.put(cambio(x.result)); };
      return x;
    }),
    listar: async () => (await transaccion(almacen, 'readonly', (a) => a.index('creada').getAll())) || [],
  };
}

export const fotos = cola('fotos');
export const eventos = cola('eventos');

export const datos = {
  leer: (clave) => transaccion('datos', 'readonly', (a) => a.get(clave)),
  escribir: (clave, valor) => transaccion('datos', 'readwrite', (a) => a.put(valor, clave)),
};

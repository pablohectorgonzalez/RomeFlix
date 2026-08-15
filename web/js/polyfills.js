/*
 * Polyfills mínimos para los navegadores de televisores.
 *
 * esbuild transpila la SINTAXIS al construir el bundle legacy, pero no añade
 * APIs que falten en el motor. Estas son las únicas que usa RomeFlix y que no
 * existen en navegadores anteriores a ~Chrome 57 (habituales en Smart TVs).
 * Cada una se instala solo si falta, así que en un navegador moderno no hace
 * absolutamente nada.
 */
(function () {
  'use strict';

  // Chrome 54+
  if (!Object.entries) {
    Object.entries = function (obj) {
      var out = [];
      for (var key in Object(obj)) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) out.push([key, obj[key]]);
      }
      return out;
    };
  }

  // Chrome 57+
  if (!String.prototype.padStart) {
    String.prototype.padStart = function (target, pad) {
      var str = String(this);
      pad = pad === undefined ? ' ' : String(pad);
      if (str.length >= target || !pad) return str;
      var fill = '';
      while (fill.length < target - str.length) fill += pad;
      return fill.slice(0, target - str.length) + str;
    };
  }

  // Chrome 47+
  if (!Array.prototype.includes) {
    Array.prototype.includes = function (item) {
      return this.indexOf(item) !== -1;
    };
  }
  if (!String.prototype.includes) {
    String.prototype.includes = function (item, from) {
      return this.indexOf(item, from || 0) !== -1;
    };
  }

  // Chrome 49+. Solo se usa para construir/leer pares clave-valor, así que el
  // shim cubre append/get/has/toString y ser iterable con for..of.
  if (typeof window.URLSearchParams !== 'function') {
    var SearchParams = function (init) {
      this._pairs = [];
      if (typeof init === 'string' && init) {
        var parts = init.replace(/^\?/, '').split('&');
        for (var i = 0; i < parts.length; i++) {
          if (!parts[i]) continue;
          var eq = parts[i].indexOf('=');
          var k = eq === -1 ? parts[i] : parts[i].slice(0, eq);
          var v = eq === -1 ? '' : parts[i].slice(eq + 1);
          this._pairs.push([decode(k), decode(v)]);
        }
      } else if (init && typeof init === 'object') {
        for (var key in init) {
          if (Object.prototype.hasOwnProperty.call(init, key)) {
            this._pairs.push([String(key), String(init[key])]);
          }
        }
      }
    };
    function decode(value) {
      try { return decodeURIComponent(String(value).replace(/\+/g, ' ')); } catch (e) { return value; }
    }
    function encode(value) {
      return encodeURIComponent(String(value)).replace(/%20/g, '+');
    }
    SearchParams.prototype.append = function (k, v) { this._pairs.push([String(k), String(v)]); };
    SearchParams.prototype.set = function (k, v) {
      this.delete(k);
      this.append(k, v);
    };
    SearchParams.prototype.get = function (k) {
      for (var i = 0; i < this._pairs.length; i++) if (this._pairs[i][0] === String(k)) return this._pairs[i][1];
      return null;
    };
    SearchParams.prototype.has = function (k) { return this.get(k) !== null; };
    SearchParams.prototype.delete = function (k) {
      this._pairs = this._pairs.filter(function (p) { return p[0] !== String(k); });
    };
    SearchParams.prototype.forEach = function (fn, thisArg) {
      for (var i = 0; i < this._pairs.length; i++) fn.call(thisArg, this._pairs[i][1], this._pairs[i][0], this);
    };
    SearchParams.prototype.toString = function () {
      return this._pairs.map(function (p) { return encode(p[0]) + '=' + encode(p[1]); }).join('&');
    };
    if (typeof Symbol === 'function' && Symbol.iterator) {
      SearchParams.prototype[Symbol.iterator] = function () {
        var i = 0, pairs = this._pairs;
        return { next: function () { return i < pairs.length ? { value: pairs[i++], done: false } : { value: undefined, done: true }; } };
      };
    }
    window.URLSearchParams = SearchParams;
  }
})();

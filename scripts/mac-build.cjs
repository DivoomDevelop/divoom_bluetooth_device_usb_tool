const base = require('../package.json').build
module.exports = {...base,mac:{...base.mac,identity:'-',hardenedRuntime:false,notarize:false}}

// webamp's package.json points "./butterchurn" types at a file it does not ship.
declare module 'webamp/butterchurn' {
  import Webamp from 'webamp'
  export default Webamp
}

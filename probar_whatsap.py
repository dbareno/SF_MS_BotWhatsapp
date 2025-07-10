from alerta_whatsapp import BotWhatsapp


bot = BotWhatsapp(grupo="Pruebas Whats auto")


# Solo mensaje:
#bot.enviar_mensaje("Prueba sin archivo")

#Mensaje + archivo:
#bot.enviar_mensaje("Prueba con archivo adjunto", ruta_archivo_local="/usr/src/app/imagenes/agp.jpg")

#Solo archivo:
#bot.enviar_mensaje("", ruta_archivo_local="/usr/src/app/imagenes/agp.jpg")
